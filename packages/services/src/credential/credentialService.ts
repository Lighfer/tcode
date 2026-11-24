import {
  createSystemCredentialCipher,
  migrateCredentialRecord,
} from "@tcode/shared/credential-security";
import { randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import {
  atomicWritePrivateTextFile,
  backupCorruptFile,
  captureCredentialFileGuard,
  type CredentialFileGuard,
  withCredentialFileMutation,
  withCredentialFileRead,
  withFileLock,
} from "@tcode/shared/node";
import {
  credentialKeySchema,
  credentialValueSchema,
  isCredentialDecryptError,
} from "@tcode/shared";
import type { ICredentialService } from "./credential.js";
import { type CredentialCipherProvider } from "./providers/credentialCipherProvider.js";
import { createServiceLogger } from "../logger/serviceLogger.js";
import {
  fingerprintCredentialRaw,
  getCredentialsFile,
  getErrorCode,
  isCorruptCredentialRecord,
  readAllCredentials,
  writeAllCredentials,
} from "./credentialStoreFile.js";

const logger = createServiceLogger("credentialService");

interface CredentialServiceDependencies {
  cipherProvider?: CredentialCipherProvider;
  /** Host 私有的持久化成功通知；不进入 Renderer/RPC 凭据接口。 */
  onDidMutate?: (event: {
    operation: "save" | "delete" | "batch" | "recover";
    keys: readonly string[];
  }) => void;
}

/** Host 私有缓存恢复能力，不进入 Renderer 的 ICredentialService 契约。 */
export interface LocalCredentialService extends ICredentialService {
  captureRecoveryGuard(): Promise<CredentialFileGuard>;
  deleteUnreadable(
    keys: readonly string[],
    options?: {
      expected?: Readonly<Record<string, string | null>>;
      removeKeys?: readonly string[];
      replacements?: Readonly<Record<string, string>>;
    },
  ): Promise<boolean>;
  loadMany(keys: readonly string[]): Promise<Record<string, string | null>>;
  updateMany(
    changes: Readonly<Record<string, string | null>>,
    options?: {
      expected?: Readonly<Record<string, string | null>>;
      assertCurrent?: () => void;
    },
  ): Promise<boolean>;
  recoverUnreadable(key: string, assertCurrent: () => void): Promise<string | null>;
  save(key: string, value: string, assertCurrent?: () => void): Promise<void>;
  delete(key: string, assertCurrent?: () => void): Promise<void>;
  /** 文件锁内“没有才写入”，返回最终保存的值；多个 Host 进程并发生成同一凭据时收敛到先写入者。 */
  saveIfAbsent(key: string, value: string): Promise<string>;
  /** 文件锁内比较后删除，只删除仍等于 expected 的值，不误删其他进程刚写入的新值。 */
  deleteIfEquals(key: string, expected: string): Promise<void>;
}

export function createCredentialService(
  dependencies: CredentialServiceDependencies = {},
): LocalCredentialService {
  const ciphers = new Map<string, CredentialCipherProvider>();
  function cipherForFile(file: string): CredentialCipherProvider {
    if (dependencies.cipherProvider) return dependencies.cipherProvider;
    let cipher = ciphers.get(file);
    if (!cipher) {
      cipher = createSystemCredentialCipher({ filePath: file });
      ciphers.set(file, cipher);
    }
    return cipher;
  }

  /** 调用方必须已在 withCredentialFileMutation 内；迁移写入与恢复共用同一代次屏障。 */
  async function readCurrentLocked(file: string) {
    const current = await readAllCredentials(file, true);
    const migrated = await migrateCredentialRecord(current, cipherForFile(file));
    if (migrated) await writeAllCredentials(file, migrated);
    return migrated ?? current;
  }

  async function readCurrent(file: string) {
    // 普通读取不取得写锁，由读取前后的恢复代次校验拒绝旧结果；仅当仍含旧格式值时进入写锁迁移一次。
    const current = await readAllCredentials(file);
    const cipher = cipherForFile(file);
    if (!Object.values(current).some((value) => cipher.needsMigration?.(value))) return current;
    return withCredentialFileMutation(file, () => readCurrentLocked(file));
  }

  return {
    captureRecoveryGuard: () => captureCredentialFileGuard(getCredentialsFile()),

    async inspectStore() {
      const file = getCredentialsFile();
      return withCredentialFileRead(file, async () => {
        let raw: Buffer;
        try {
          raw = await readFile(file);
        } catch (error) {
          if (getErrorCode(error) === "ENOENT") return { status: "healthy" as const };
          throw error;
        }
        return isCorruptCredentialRecord(raw)
          ? { status: "corrupt" as const, fingerprint: fingerprintCredentialRaw(raw) }
          : { status: "healthy" as const };
      });
    },

    async recoverStore(expected) {
      if (!/^[a-f0-9]{64}$/.test(expected)) {
        throw new Error("Invalid credential recovery fingerprint");
      }
      const file = getCredentialsFile();
      const result = await withFileLock(file, async () => {
        let raw: Buffer;
        try {
          raw = await readFile(file);
        } catch (error) {
          if (getErrorCode(error) === "ENOENT") return { status: "changed" as const };
          throw error;
        }
        if (fingerprintCredentialRaw(raw) !== expected || !isCorruptCredentialRecord(raw)) {
          return { status: "changed" as const };
        }
        let backupPath = await backupCorruptFile(file);
        if (!(await readFile(backupPath)).equals(raw)) {
          backupPath = `${file}.corrupt-${fingerprintCredentialRaw(raw).slice(0, 24)}.${randomUUID()}.bak`;
          await writeFile(backupPath, raw, { flag: "wx", mode: 0o600 });
          if (!(await readFile(backupPath)).equals(raw)) {
            throw new Error("Credential backup verification failed");
          }
        }
        // 先持久化代次，使跨进程旧读写作废；后续替换失败时原件仍在，用户可重新确认。
        await atomicWritePrivateTextFile(`${file}.recovery-generation`, randomUUID());
        await atomicWritePrivateTextFile(file, "{}\n");
        logger.info(undefined, "corrupt credential store recovered after confirmation", {
          backupPath,
        });
        return { status: "recovered" as const, backupPath };
      });
      if (result.status === "recovered") {
        try {
          dependencies.onDidMutate?.({ operation: "recover", keys: [] });
        } catch (error) {
          logger.warn(undefined, "credential recovery notification failed", { error });
        }
      }
      return result;
    },

    async deleteUnreadable(keys, options) {
      const credentialsFile = getCredentialsFile();
      const cipherProvider = cipherForFile(credentialsFile);
      const validatedKeys = keys.map((key) => credentialKeySchema.parse(key));
      const removeKeys = (options?.removeKeys ?? keys).map((key) => credentialKeySchema.parse(key));
      const replacementEntries = await Promise.all(
        Object.entries(options?.replacements ?? {}).map(
          async ([key, value]) =>
            [
              credentialKeySchema.parse(key),
              await cipherProvider.encrypt(credentialValueSchema.parse(value)),
            ] as const,
        ),
      );
      const deleted = await withCredentialFileMutation(credentialsFile, async () => {
        const creds = await readCurrentLocked(credentialsFile);
        for (const [key, expected] of Object.entries(options?.expected ?? {})) {
          const value = creds[credentialKeySchema.parse(key)];
          try {
            if ((value === undefined ? null : await cipherProvider.decrypt(value)) !== expected) {
              return false;
            }
          } catch (error) {
            if (!isCredentialDecryptError(error)) throw error;
            return false;
          }
        }
        const unreadable = (
          await Promise.all(
            validatedKeys.map(async (key) => {
              if (creds[key] === undefined) return false;
              try {
                await cipherProvider.decrypt(creds[key]);
                return false;
              } catch (error) {
                if (!isCredentialDecryptError(error)) throw error;
                return true;
              }
            }),
          )
        ).some(Boolean);
        if (!unreadable) return false;
        for (const key of removeKeys) delete creds[key];
        for (const [key, value] of replacementEntries) creds[key] = value;
        await writeAllCredentials(credentialsFile, creds);
        return true;
      });
      if (deleted) {
        dependencies.onDidMutate?.({
          operation: "batch",
          keys: [...removeKeys, ...replacementEntries.map(([key]) => key)],
        });
      }
      return deleted;
    },

    async loadMany(keys) {
      const credentialsFile = getCredentialsFile();
      const cipherProvider = cipherForFile(credentialsFile);
      const validatedKeys = keys.map((key) => credentialKeySchema.parse(key));
      const creds = await readCurrent(credentialsFile);
      return Object.fromEntries(
        await Promise.all(
          validatedKeys.map(async (key) => [
            key,
            creds[key] === undefined ? null : await cipherProvider.decrypt(creds[key]),
          ]),
        ),
      );
    },

    async updateMany(changes, options) {
      const credentialsFile = getCredentialsFile();
      const cipherProvider = cipherForFile(credentialsFile);
      const entries = await Promise.all(
        Object.entries(changes).map(
          async ([key, value]) =>
            [
              credentialKeySchema.parse(key),
              value === null
                ? null
                : await cipherProvider.encrypt(credentialValueSchema.parse(value)),
            ] as const,
        ),
      );
      const expected = Object.entries(options?.expected ?? {}).map(
        ([key, value]) =>
          [
            credentialKeySchema.parse(key),
            value === null ? null : credentialValueSchema.parse(value),
          ] as const,
      );
      const committed = await withCredentialFileMutation(credentialsFile, async () => {
        const creds = await readCurrentLocked(credentialsFile);
        for (const [key, value] of expected) {
          const current =
            creds[key] === undefined ? null : await cipherProvider.decrypt(creds[key]);
          if (current !== value) return false;
        }
        options?.assertCurrent?.();
        for (const [key, value] of entries) {
          if (value === null) delete creds[key];
          else creds[key] = value;
        }
        await writeAllCredentials(credentialsFile, creds);
        return true;
      });
      if (committed && entries.length > 0) {
        dependencies.onDidMutate?.({ operation: "batch", keys: entries.map(([key]) => key) });
      }
      return committed;
    },

    async recoverUnreadable(key, assertCurrent) {
      const credentialsFile = getCredentialsFile();
      const cipherProvider = cipherForFile(credentialsFile);
      const validatedKey = credentialKeySchema.parse(key);
      let deleted = false;
      const value = await withCredentialFileMutation(credentialsFile, async () => {
        assertCurrent();
        const creds = await readCurrentLocked(credentialsFile);
        assertCurrent();
        const rawValue = creds[validatedKey];
        if (rawValue === undefined) return null;
        try {
          return await cipherProvider.decrypt(rawValue);
        } catch (error) {
          if (!isCredentialDecryptError(error)) throw error;
        }
        delete creds[validatedKey];
        await writeAllCredentials(credentialsFile, creds);
        deleted = true;
        return null;
      });
      if (deleted) dependencies.onDidMutate?.({ operation: "delete", keys: [validatedKey] });
      return value;
    },

    async load(key: string): Promise<string | null> {
      const credentialsFile = getCredentialsFile();
      const cipherProvider = cipherForFile(credentialsFile);
      const validatedKey = credentialKeySchema.parse(key);
      const creds = await readCurrent(credentialsFile);
      const rawValue = creds[validatedKey];
      if (rawValue === undefined) {
        return null;
      }

      return await cipherProvider.decrypt(rawValue);
    },

    async save(key: string, value: string, assertCurrent?: () => void): Promise<void> {
      const credentialsFile = getCredentialsFile();
      const cipherProvider = cipherForFile(credentialsFile);
      const validatedKey = credentialKeySchema.parse(key);
      const validatedValue = credentialValueSchema.parse(value);
      const encryptedValue = await cipherProvider.encrypt(validatedValue);
      await withCredentialFileMutation(credentialsFile, async () => {
        const creds = await readCurrentLocked(credentialsFile);
        assertCurrent?.();
        creds[validatedKey] = encryptedValue;
        await writeAllCredentials(credentialsFile, creds);
      });
      dependencies.onDidMutate?.({ operation: "save", keys: [validatedKey] });
    },

    async delete(key: string, assertCurrent?: () => void): Promise<void> {
      const credentialsFile = getCredentialsFile();
      const validatedKey = credentialKeySchema.parse(key);
      await withCredentialFileMutation(credentialsFile, async () => {
        const creds = await readCurrentLocked(credentialsFile);
        assertCurrent?.();
        delete creds[validatedKey];
        await writeAllCredentials(credentialsFile, creds);
      });
      dependencies.onDidMutate?.({ operation: "delete", keys: [validatedKey] });
    },

    async saveIfAbsent(key: string, value: string): Promise<string> {
      const validatedKey = credentialKeySchema.parse(key);
      const validatedValue = credentialValueSchema.parse(value);
      const credentialsFile = getCredentialsFile();
      const cipherProvider = cipherForFile(credentialsFile);
      let saved = false;
      const current = await withCredentialFileMutation(credentialsFile, async () => {
        const creds = await readCurrentLocked(credentialsFile);
        const existing = creds[validatedKey];
        if (existing !== undefined) {
          return await cipherProvider.decrypt(existing);
        }
        creds[validatedKey] = await cipherProvider.encrypt(validatedValue);
        await writeAllCredentials(credentialsFile, creds);
        saved = true;
        return validatedValue;
      });
      if (saved) dependencies.onDidMutate?.({ operation: "save", keys: [validatedKey] });
      return current;
    },

    async deleteIfEquals(key: string, expected: string): Promise<void> {
      const validatedKey = credentialKeySchema.parse(key);
      const credentialsFile = getCredentialsFile();
      const cipherProvider = cipherForFile(credentialsFile);
      const deleted = await withCredentialFileMutation(credentialsFile, async () => {
        const creds = await readCurrentLocked(credentialsFile);
        const existing = creds[validatedKey];
        if (existing === undefined || (await cipherProvider.decrypt(existing)) !== expected) {
          return false;
        }
        delete creds[validatedKey];
        await writeAllCredentials(credentialsFile, creds);
        return true;
      });
      if (deleted) dependencies.onDidMutate?.({ operation: "delete", keys: [validatedKey] });
    },
  };
}
