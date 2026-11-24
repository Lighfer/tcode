import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { homedir, platform, userInfo } from "node:os";
import { link, readFile, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import {
  CREDENTIAL_DECRYPT_ERROR_CODE,
  CREDENTIAL_DECRYPT_ERROR_PREFIX,
} from "../credential-errors.js";
import type {
  CredentialKeyStore,
  PrivateFileKeyFallbackOptions,
  SystemCredentialCipherOptions,
} from "./contract.js";

export const LEGACY_PREFIX = "enc:v1:";
export const SYSTEM_PREFIX = "enc:v2:";
const ALGORITHM = "aes-256-gcm";
export const KEY_BYTES = 32;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const SYSTEM_SERVICE = "TCode Credential Encryption";
/** 与凭据文件同目录的来源标记；内容只能是 OS_SOURCE_MARKER，不含密钥。 */
export const CREDENTIAL_SOURCE_FILE = "credential-source";
export const OS_SOURCE_MARKER = "os\n";
export const OS_CIPHERTEXT_PREFIX = `${SYSTEM_PREFIX}os:`;
const KEY_FINGERPRINT_PATTERN = /^[a-f0-9]{24}$/;
export const ENCODED_KEY_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export interface KeyMaterial {
  key: Buffer;
  source: "os" | "env";
  legacySecret?: string;
}

const systemKeys = new Map<string, Promise<KeyMaterial>>();
const injectedSystemKeys = new WeakMap<CredentialKeyStore, Map<string, Promise<KeyMaterial>>>();
// 默认关闭；只有 Linux Desktop Main 开启。Server 与独立 CLI 保持显式配置要求。
let privateFileKeyFallback: PrivateFileKeyFallbackOptions | undefined;

export function getPrivateFileKeyFallback(): PrivateFileKeyFallbackOptions | undefined {
  return privateFileKeyFallback;
}

/**
 * Linux Desktop Main 专用：Secret Service 不可用时，允许尚未绑定任何来源的凭据目录改用
 * 同目录私有 credential-secret。来源决策按进程共享，必须早于首次凭据访问；
 * 已有加载结果时返回 false 且不改变行为，避免同一进程出现两种来源规则。
 */
export function enablePrivateFileKeyFallback(options: PrivateFileKeyFallbackOptions = {}): boolean {
  if (systemKeys.size > 0) return false;
  privateFileKeyFallback = options;
  return true;
}

export function keyCacheFor(store?: CredentialKeyStore): Map<string, Promise<KeyMaterial>> {
  if (!store) return systemKeys;
  let cache = injectedSystemKeys.get(store);
  if (!cache) {
    cache = new Map();
    injectedSystemKeys.set(store, cache);
  }
  return cache;
}

export function digest(value: string | Buffer): Buffer {
  return createHash("sha256").update(value).digest();
}

export function decryptError(): Error {
  return Object.assign(
    new Error(`${CREDENTIAL_DECRYPT_ERROR_PREFIX}Invalid encrypted credential`),
    { code: CREDENTIAL_DECRYPT_ERROR_CODE },
  );
}

export function unavailable(): Error {
  // 系统库锁定/缺失不能冒充密文损坏，否则既有恢复逻辑会误删登录态。
  return Object.assign(
    new Error(
      "System credential storage is unavailable. Unlock the OS credential store and restart to retry; headless servers require Secret Service, TCODE_CREDENTIAL_SECRET, or a readable TCODE_CREDENTIAL_SECRET_FILE of 32–4096 bytes. Do not configure both managed secret sources.",
    ),
    { code: "CREDENTIAL_SECURE_STORAGE_UNAVAILABLE" },
  );
}

export function seal(value: string, key: Buffer): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const bytes = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), bytes].map((part) => part.toString("base64url")).join(".");
}

export function open(payload: string, key: Buffer): string {
  const parts = payload.split(".");
  if (parts.length !== 3 || parts.some((part) => !/^[A-Za-z0-9_-]*$/.test(part)))
    throw decryptError();
  const [iv, tag, bytes] = parts.map((part) => Buffer.from(part, "base64url"));
  if (!iv || !tag || !bytes || iv.length !== IV_BYTES || tag.length !== TAG_BYTES)
    throw decryptError();
  try {
    const cipher = createDecipheriv(ALGORITHM, key, iv);
    cipher.setAuthTag(tag);
    return Buffer.concat([cipher.update(bytes), cipher.final()]).toString("utf8");
  } catch {
    throw decryptError();
  }
}

export function legacyKeyCandidates(env: Readonly<Record<string, string | undefined>>): Buffer[] {
  let username = "unknown";
  try {
    username = userInfo().username;
  } catch {
    /* 兼容旧版本的同一默认推导规则。 */
  }
  const fallback = `tcode-credential-fallback:${platform()}:${homedir()}:${username}`;
  const secret = env.TCODE_CREDENTIAL_SECRET;
  const keys = [...new Set([secret || fallback, secret?.trim() || fallback, fallback])].map(digest);
  return keys;
}

export async function resolveManagedSecret(
  options: Pick<SystemCredentialCipherOptions, "filePath" | "env">,
  discoverDefault = false,
): Promise<string | undefined> {
  const env = options.env ?? process.env;
  if (env.TCODE_CREDENTIAL_SECRET && env.TCODE_CREDENTIAL_SECRET_FILE) throw unavailable();
  if (env.TCODE_CREDENTIAL_SECRET) return env.TCODE_CREDENTIAL_SECRET;
  const explicit = env.TCODE_CREDENTIAL_SECRET_FILE;
  if (!explicit && !discoverDefault) return undefined;
  const path = explicit || join(dirname(resolve(options.filePath)), "credential-secret");
  const metadata = await stat(path).catch((error) => {
    if (!explicit && (error as { code?: string }).code === "ENOENT") return null;
    throw unavailable();
  });
  if (!metadata) return undefined;
  if (
    !metadata.isFile() ||
    (!explicit && process.platform !== "win32" && (metadata.mode & 0o077) !== 0)
  )
    throw unavailable();
  const value = await readFile(path, "utf8").catch(() => {
    throw unavailable();
  });
  const bytes = Buffer.byteLength(value, "utf8");
  if (bytes < 32 || bytes > 4096) throw unavailable();
  return value;
}

export function systemKeyStore(filePath: string): CredentialKeyStore {
  let entry: Promise<import("@napi-rs/keyring").AsyncEntry> | undefined;
  const getEntry = () => {
    entry ??= import("@napi-rs/keyring")
      .then(
        ({ AsyncEntry }) =>
          new AsyncEntry(SYSTEM_SERVICE, digest(resolve(filePath)).toString("hex"), {
            linux: { store: "secret-service" },
          }),
      )
      .catch(() => {
        entry = undefined;
        throw unavailable();
      });
    return entry;
  };
  return {
    async get() {
      try {
        return await (await getEntry()).getPassword();
      } catch {
        throw unavailable();
      }
    },
    async set(value) {
      try {
        await (await getEntry()).setPassword(value);
      } catch {
        throw unavailable();
      }
    },
  };
}

export function keyFingerprint(key: Buffer): string {
  return digest(key).toString("hex").slice(0, 24);
}

/** 系统条目中编码密钥的指纹；格式不合法时返回 null。 */
export function encodedKeyFingerprint(encoded: string): string | null {
  return ENCODED_KEY_PATTERN.test(encoded)
    ? keyFingerprint(Buffer.from(encoded, "base64url"))
    : null;
}

/** 读取凭据容器中 os 来源密文的密钥指纹；文件缺失或无法解析时视为没有。 */
export async function readOsKeyFingerprints(filePath: string): Promise<Set<string>> {
  const raw = await readFile(filePath, "utf8").catch((error) => {
    if ((error as { code?: string }).code === "ENOENT") return "";
    throw error;
  });
  const fingerprints = new Set<string>();
  let record: unknown;
  try {
    record = JSON.parse(raw || "{}");
  } catch {
    return fingerprints;
  }
  if (!record || typeof record !== "object") return fingerprints;
  for (const value of Object.values(record)) {
    if (typeof value !== "string" || !value.startsWith(OS_CIPHERTEXT_PREFIX)) continue;
    const fingerprint = value.slice(OS_CIPHERTEXT_PREFIX.length).split(":")[0];
    if (fingerprint && KEY_FINGERPRINT_PATTERN.test(fingerprint)) fingerprints.add(fingerprint);
  }
  return fingerprints;
}

/** 凭据目录的来源是否已固定为 os；标记缺失视为未固定，其他读取错误向上抛出。 */
export async function isOsSourcePinned(filePath: string): Promise<boolean> {
  const marker = await readFile(join(dirname(filePath), CREDENTIAL_SOURCE_FILE), "utf8").catch(
    (error) => {
      if ((error as { code?: string }).code === "ENOENT") return null;
      throw error;
    },
  );
  return marker === OS_SOURCE_MARKER;
}

/** 调用方须持有 keyring 锁并确认目录未绑定来源；已有文件绝不覆盖。 */
export async function publishPrivateSecretFile(secretPath: string): Promise<void> {
  const temporary = `${secretPath}.${process.pid}.${randomBytes(12).toString("hex")}.tmp`;
  try {
    await writeFile(temporary, randomBytes(KEY_BYTES).toString("base64url"), {
      mode: 0o600,
      flag: "wx",
    });
    // 先完整写入，再排他发布；rename 会覆盖另一创建者，直接写目标会暴露半个密钥。
    await link(temporary, secretPath).catch((error) => {
      if ((error as { code?: string }).code !== "EEXIST") throw error;
    });
  } finally {
    await rm(temporary, { force: true });
  }
}
