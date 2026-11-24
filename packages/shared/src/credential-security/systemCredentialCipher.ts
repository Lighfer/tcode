import { randomBytes } from "node:crypto";
import { lstat, readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { CREDENTIAL_DECRYPT_ERROR_CODE } from "../credential-errors.js";
import { atomicWritePrivateTextFile, withFileLock } from "../node/privateFilePersistence.js";
import type {
  CredentialCipher,
  SystemCredentialCipher,
  SystemCredentialCipherOptions,
} from "./contract.js";
import {
  CREDENTIAL_SOURCE_FILE,
  ENCODED_KEY_PATTERN,
  KEY_BYTES,
  LEGACY_PREFIX,
  OS_SOURCE_MARKER,
  SYSTEM_PREFIX,
  decryptError,
  digest,
  enablePrivateFileKeyFallback,
  encodedKeyFingerprint,
  getPrivateFileKeyFallback,
  isOsSourcePinned,
  keyCacheFor,
  keyFingerprint,
  legacyKeyCandidates,
  open,
  publishPrivateSecretFile,
  readOsKeyFingerprints,
  resolveManagedSecret,
  seal,
  systemKeyStore,
  unavailable,
  type KeyMaterial,
} from "./keyMaterial.js";

export { enablePrivateFileKeyFallback };

/** 仅兼容旧容器及显式 fixture；默认运行时必须使用 createSystemCredentialCipher。 */
export function createLegacyCredentialCipher(
  env: Readonly<Record<string, string | undefined>> = process.env,
): { encrypt(value: string): string; decrypt(value: string): string } {
  return createLegacyCipher(legacyKeyCandidates(env));
}

function createLegacyCipher(keys: Buffer[], writeKey = keys[0]!) {
  return {
    encrypt: (value: string) => LEGACY_PREFIX + seal(value, writeKey),
    decrypt(value: string) {
      if (value.startsWith(LEGACY_PREFIX)) {
        for (const key of keys) {
          try {
            return open(value.slice(LEGACY_PREFIX.length), key);
          } catch {
            /* 继续尝试另一端的历史规则。 */
          }
        }
        throw decryptError();
      }
      if (value.startsWith("enc:")) throw decryptError();
      return value;
    },
  };
}

export function createSystemCredentialCipher(
  options: SystemCredentialCipherOptions,
): SystemCredentialCipher {
  const env = options.env ?? process.env;
  let managedSecret: Promise<string | undefined> | undefined;
  // 此处只解析显式配置；默认文件必须在下方所有调用者共用的 keyring 锁内发现，避免来源竞态。
  const getManagedSecret = () => (managedSecret ??= resolveManagedSecret(options));
  const filePath = resolve(options.filePath);
  const store = options.keyStore ?? systemKeyStore(filePath);
  const cache = keyCacheFor(options.keyStore);
  const getKey = async (create: boolean): Promise<KeyMaterial> => {
    const secret = await getManagedSecret();
    if (secret) return { key: digest(secret), source: "env", legacySecret: secret };
    const existing = cache.get(filePath);
    if (existing) return existing;
    // 创建与读取分开：解密缺密钥的旧文件时禁止生成替代密钥、误判损坏并清理身份。
    let lockAcquired = false;
    const pendingKey = withFileLock(`${filePath}.keyring`, async () => {
      lockAcquired = true;
      try {
        const sourcePath = join(dirname(filePath), CREDENTIAL_SOURCE_FILE);
        const pinnedSource = await readFile(sourcePath, "utf8").catch((error) => {
          if ((error as { code?: string }).code === "ENOENT") return null;
          throw error;
        });
        if (pinnedSource !== null && pinnedSource !== OS_SOURCE_MARKER) throw unavailable();
        const raw = await readFile(filePath, "utf8").catch((error) => {
          if ((error as { code?: string }).code === "ENOENT") return "";
          throw error;
        });
        const useOs = pinnedSource !== null || raw.includes("enc:v2:os:");
        if (!useOs) {
          const value = await resolveManagedSecret({ filePath, env: {} }, true);
          if (value) return { key: digest(value), source: "env", legacySecret: value } as const;
          if (raw.includes("enc:v2:env:")) throw unavailable();
        }
        const unbound = create && !useOs && !raw.includes(SYSTEM_PREFIX);
        let encoded: string | null;
        try {
          encoded = await store.get();
          if (encoded === null && unbound) {
            encoded = randomBytes(KEY_BYTES).toString("base64url");
            await store.set(encoded);
            if ((await store.get()) !== encoded) throw unavailable();
          }
          if (!encoded || !ENCODED_KEY_PATTERN.test(encoded)) throw unavailable();
        } catch (error) {
          const privateFallback = getPrivateFileKeyFallback();
          if (!privateFallback || !unbound) throw error;
          await publishPrivateSecretFile(join(dirname(filePath), "credential-secret"));
          const value = await resolveManagedSecret({ filePath, env: {} }, true);
          if (!value) throw unavailable();
          privateFallback.onFallback?.();
          return { key: digest(value), source: "env", legacySecret: value } as const;
        }
        const key = Buffer.from(encoded, "base64url");
        if (key.length !== KEY_BYTES) throw unavailable();
        if (!pinnedSource) await atomicWritePrivateTextFile(sourcePath, OS_SOURCE_MARKER);
        return { key, source: "os" } as const;
      } catch {
        throw unavailable();
      }
    });
    cache.set(filePath, pendingKey);
    pendingKey.catch(() => {
      if (!lockAcquired && cache.get(filePath) === pendingKey) cache.delete(filePath);
    });
    return pendingKey;
  };
  return {
    async initialize() {
      await getKey(true);
    },
    needsMigration: (value) => !value.startsWith(SYSTEM_PREFIX),
    async shareKeyWithCopiedCredentials(targetFilePath, targetKeyStore) {
      const target = resolve(targetFilePath);
      if (target === filePath) return;
      const [sourcePrints, targetPrints, sourcePinned, targetPinned] = await Promise.all([
        readOsKeyFingerprints(filePath),
        readOsKeyFingerprints(target),
        isOsSourcePinned(filePath),
        isOsSourcePinned(target),
      ]);
      let requiredFingerprint: string | null;
      if (targetPrints.size === 1) {
        const [fingerprint] = targetPrints;
        if (!fingerprint || !sourcePrints.has(fingerprint)) return;
        requiredFingerprint = fingerprint;
      } else if (targetPrints.size === 0 && targetPinned && sourcePinned) {
        requiredFingerprint = null;
      } else {
        return;
      }
      const targetStore = targetKeyStore ?? systemKeyStore(target);
      const registered = await targetStore.get().catch(() => {
        throw unavailable();
      });
      const registeredFingerprint = registered === null ? null : encodedKeyFingerprint(registered);
      if (
        registeredFingerprint !== null &&
        (requiredFingerprint === null || registeredFingerprint === requiredFingerprint)
      )
        return;
      const { key, source } = await getKey(false);
      if (
        source !== "os" ||
        (requiredFingerprint !== null && keyFingerprint(key) !== requiredFingerprint)
      )
        return;
      const encoded = key.toString("base64url");
      await withFileLock(`${target}.keyring`, async () => {
        try {
          const existing = await targetStore.get();
          if (existing === encoded) return;
          if (existing !== null) throw unavailable();
          await targetStore.set(encoded);
          if ((await targetStore.get()) !== encoded) throw unavailable();
        } catch {
          throw unavailable();
        }
      });
    },
    async encrypt(value) {
      const { key, source } = await getKey(true);
      const fingerprint = keyFingerprint(key);
      return `${SYSTEM_PREFIX}${source}:${fingerprint}:${seal(value, key)}`;
    },
    async decrypt(value) {
      if (!value.startsWith(SYSTEM_PREFIX)) {
        if (value.startsWith("enc:") && !value.startsWith(LEGACY_PREFIX)) throw decryptError();
        const { legacySecret } = await getKey(true);
        return createLegacyCredentialCipher({
          ...env,
          TCODE_CREDENTIAL_SECRET: legacySecret,
        }).decrypt(value);
      }
      const parts = value.slice(SYSTEM_PREFIX.length).split(":");
      if (
        parts.length !== 3 ||
        !parts[0] ||
        !parts[1] ||
        !parts[2] ||
        !["os", "env"].includes(parts[0]) ||
        !/^[a-f0-9]{24}$/.test(parts[1])
      )
        throw decryptError();
      const { key, source } = await getKey(false);
      if (parts[0] !== source) throw unavailable();
      if (keyFingerprint(key) !== parts[1]) throw unavailable();
      return open(parts[2], key);
    },
  };
}

/** Desktop 显式请求远端准备；随机密钥只在目标机生成，不能随连接结果返回。 */
export async function prepareServerCredentialStorage(
  options: Pick<SystemCredentialCipherOptions, "filePath" | "env">,
): Promise<void> {
  const env = options.env ?? process.env;
  if (env.TCODE_CREDENTIAL_SECRET || env.TCODE_CREDENTIAL_SECRET_FILE) return;
  const filePath = resolve(options.filePath);
  const secretPath = join(dirname(filePath), "credential-secret");
  await withFileLock(filePath, () =>
    withFileLock(`${filePath}.keyring`, async () => {
      const existing = await lstat(secretPath).catch((error) => {
        if ((error as { code?: string }).code === "ENOENT") return null;
        throw error;
      });
      if (existing) return;
      const pinnedSource = await readFile(
        join(dirname(filePath), CREDENTIAL_SOURCE_FILE),
        "utf8",
      ).catch((error) => {
        if ((error as { code?: string }).code === "ENOENT") return null;
        throw error;
      });
      if (pinnedSource !== null) {
        if (pinnedSource !== OS_SOURCE_MARKER) throw unavailable();
        return;
      }
      const raw = await readFile(filePath, "utf8").catch((error) => {
        if ((error as { code?: string }).code === "ENOENT") return "";
        throw error;
      });
      if (raw.includes(SYSTEM_PREFIX)) return;
      await publishPrivateSecretFile(secretPath);
    }),
  );
}

/** Server 无交互 shell；读取持久私有文件，准备动作由启动命令显式负责。 */
export async function createLegacyServerCredentialCipher(
  options: Pick<SystemCredentialCipherOptions, "filePath" | "env">,
): Promise<CredentialCipher> {
  return await withFileLock(options.filePath, async () => {
    const raw = await readFile(options.filePath, "utf8").catch((error) => {
      if ((error as { code?: string }).code === "ENOENT") return "";
      throw error;
    });
    if (raw.includes(SYSTEM_PREFIX)) throw unavailable();
    const env = options.env ?? process.env;
    const secret = await resolveManagedSecret(options, true);
    const keys = legacyKeyCandidates({ ...env, TCODE_CREDENTIAL_SECRET: secret });
    let values: string[] = [];
    try {
      values = Object.values(JSON.parse(raw || "{}")).filter(
        (value): value is string => typeof value === "string" && value.startsWith(LEGACY_PREFIX),
      );
    } catch {
      /* 损坏容器仍由既有 Store 恢复路径处理。 */
    }
    const writeKey =
      keys.find((key) =>
        values.some((value) => {
          try {
            open(value.slice(LEGACY_PREFIX.length), key);
            return true;
          } catch {
            return false;
          }
        }),
      ) ??
      (env.TCODE_CREDENTIAL_SECRET || env.TCODE_CREDENTIAL_SECRET_FILE
        ? keys[0]!
        : legacyKeyCandidates(env)[0]!);
    const cipher = createLegacyCipher(keys, writeKey);
    return {
      ...cipher,
      decrypt(value: string) {
        if (value.startsWith(SYSTEM_PREFIX)) throw unavailable();
        return cipher.decrypt(value);
      },
    };
  });
}

export async function createServerCredentialCipher(
  options: SystemCredentialCipherOptions,
): Promise<SystemCredentialCipher> {
  const env = options.env ?? process.env;
  const defaultFile = join(dirname(resolve(options.filePath)), "credential-secret");
  try {
    const cipher = createSystemCredentialCipher({ ...options, env });
    await cipher.initialize();
    return cipher;
  } catch (error) {
    throw Object.assign(
      new Error(
        `Remote credential storage unavailable. Restore or create the correct private (0600), 32–4096 byte credential-secret file in the remote TCode config directory (${dirname(defaultFile)}), then reconnect. Or configure TCODE_CREDENTIAL_SECRET_FILE before starting the remote service. Existing encrypted data requires its original key.`,
        { cause: error },
      ),
      { code: "CREDENTIAL_SECURE_STORAGE_UNAVAILABLE" },
    );
  }
}

/** 调用方须在既有文件锁内读、迁移和写；不会修改传入对象，失败时不产生半份迁移。 */
export async function migrateCredentialRecord(
  record: Readonly<Record<string, string>>,
  cipher: CredentialCipher,
): Promise<Record<string, string> | null> {
  const needsMigration = cipher.needsMigration;
  if (!needsMigration) return null;
  if (!Object.values(record).some((value) => needsMigration(value))) return null;
  for (const value of Object.values(record)) {
    if (needsMigration(value)) continue;
    try {
      await cipher.decrypt(value);
    } catch (error) {
      if ((error as { code?: unknown })?.code !== CREDENTIAL_DECRYPT_ERROR_CODE) throw error;
    }
  }
  const next = { ...record };
  let changed = false;
  for (const [key, value] of Object.entries(record)) {
    if (!needsMigration(value)) continue;
    let plain: string;
    try {
      plain = await cipher.decrypt(value);
    } catch (error) {
      if ((error as { code?: unknown })?.code === CREDENTIAL_DECRYPT_ERROR_CODE) continue;
      throw error;
    }
    next[key] = await cipher.encrypt(plain);
    changed = true;
  }
  return changed ? next : null;
}
