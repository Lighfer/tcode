import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  atomicWritePrivateTextFile,
  backupCorruptFile,
  withCredentialFileRead,
} from "@tcode/shared/node";
import { credentialRecordSchema } from "@tcode/shared";
import { createServiceLogger } from "../logger/serviceLogger.js";
import { getAppConfigDir } from "../paths.js";

const logger = createServiceLogger("credentialService");

export function getCredentialsDir(): string {
  return getAppConfigDir();
}

export function getCredentialsFile(): string {
  return join(getCredentialsDir(), "credentials.json");
}

export function getErrorCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null || !("code" in error)) {
    return undefined;
  }
  const code = (error as { code?: unknown }).code;
  return typeof code === "string" ? code : undefined;
}

export function parseCredentialRecord(raw: Buffer): Record<string, string> {
  return credentialRecordSchema.parse(
    JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw)),
  );
}

export function isCorruptCredentialRecord(raw: Buffer): boolean {
  try {
    parseCredentialRecord(raw);
    return false;
  } catch {
    return true;
  }
}

export function fingerprintCredentialRaw(raw: Buffer): string {
  return createHash("sha256").update(raw).digest("hex");
}

async function readAllUnchecked(credentialsFile: string): Promise<Record<string, string>> {
  let raw: Buffer;
  try {
    raw = await readFile(credentialsFile);
  } catch (error) {
    if (getErrorCode(error) === "ENOENT") {
      return {};
    }
    throw new Error(`Unable to read TCode credentials: ${credentialsFile}`, { cause: error });
  }

  try {
    return parseCredentialRecord(raw);
  } catch (error) {
    // 把损坏 JSON/schema 当成空 store 后继续 save 会清空其他登录与设备令牌凭据。
    // 保留损坏文件证据并向上传递错误，禁止自动覆盖。
    const backupPath = await backupCorruptFile(credentialsFile).catch(() => undefined);
    logger.warn(undefined, "read failed; refusing to overwrite corrupt credential store", {
      backupPath,
      credentialsFile,
    });
    throw new Error(`TCode credentials are corrupt: ${credentialsFile}`, { cause: error });
  }
}

export async function readAllCredentials(
  credentialsFile = getCredentialsFile(),
  locked = false,
): Promise<Record<string, string>> {
  if (locked) return readAllUnchecked(credentialsFile);
  return withCredentialFileRead(credentialsFile, () => readAllUnchecked(credentialsFile));
}

export async function writeAllCredentials(
  credentialsFile: string,
  data: Record<string, string>,
): Promise<void> {
  // 凭据路径必须在每次请求时从当前环境解析，避免测试切换 HOME/TCODE_HOME 后仍写入旧目录。
  await atomicWritePrivateTextFile(credentialsFile, `${JSON.stringify(data, null, 2)}\n`);
}
