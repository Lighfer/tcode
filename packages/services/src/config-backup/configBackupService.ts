import { readFile } from "node:fs/promises";
import {
  CONFIG_BACKUP_DEFAULT_FILENAME,
  CONFIG_BACKUP_INVALID_PACKAGE_ERROR_CODE,
  CONFIG_BACKUP_LOCAL_ONLY_ERROR_CODE,
  CONFIG_BACKUP_PAYLOAD_KIND,
  appSettingsPatchSchema,
  type AppSettings,
  type ConfigBackupImportResult,
} from "@tcode/shared";
import type { PersonalProviderConfigRepository } from "@tcode/provider";
import { decodeProviderConfigFile, encodeProviderConfigFile } from "@tcode/provider-node";
import { accountSettingsSnapshot, type ISettingService } from "../setting/setting.js";
import type { IConfigBackupService } from "./configBackup.js";
import {
  decryptConfigBackupPayload,
  encryptConfigBackupPayload,
  parseConfigBackupEnvelope,
} from "./configBackupCipher.js";
import { pickPortableSettings } from "./portableSettings.js";
import { createConfigBackupWebdavClient, type ConfigBackupFetch } from "./configBackupWebdav.js";
import { createServiceLogger } from "../logger/serviceLogger.js";

const log = createServiceLogger("config-backup");

interface ConfigBackupPayload {
  kind: typeof CONFIG_BACKUP_PAYLOAD_KIND;
  exportedAt: string;
  settings: Partial<AppSettings>;
  providerConfig: ReturnType<typeof encodeProviderConfigFile> | null;
}

function codedError(code: string, message: string): Error & { code: string } {
  return Object.assign(new Error(message), { code });
}

function bytesToBase64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64");
}

function base64ToBytes(value: string): Uint8Array {
  return new Uint8Array(Buffer.from(value, "base64"));
}

function defaultFetch(): ConfigBackupFetch {
  return async (url, init) => {
    const response = await fetch(url, {
      method: init.method,
      headers: init.headers,
      body: init.body,
    });
    const buffer = new Uint8Array(await response.arrayBuffer());
    return { status: response.status, ok: response.ok, body: buffer };
  };
}

export interface CreateConfigBackupServiceOptions {
  settingService: ISettingService;
  personalRepository: PersonalProviderConfigRepository;
  fetchImpl?: ConfigBackupFetch;
}

/** 本地文件和 WebDAV 共用备份格式与导入顺序，设置和模型各自通过原服务提交。 */
export function createConfigBackupService(
  options: CreateConfigBackupServiceOptions,
): IConfigBackupService {
  const webdav = createConfigBackupWebdavClient(options.fetchImpl ?? defaultFetch());

  const buildEncryptedBytes = async (passphrase: string): Promise<Uint8Array> => {
    const settings = await options.settingService.get();
    const providerSnapshot = await options.personalRepository.read();
    const payload: ConfigBackupPayload = {
      kind: CONFIG_BACKUP_PAYLOAD_KIND,
      exportedAt: new Date().toISOString(),
      settings: pickPortableSettings(settings),
      providerConfig: encodeProviderConfigFile({
        providers: providerSnapshot.providers,
        models: providerSnapshot.models,
        providerOrder: providerSnapshot.providerOrder,
        defaultModelSelection: providerSnapshot.defaultModelSelection,
      }),
    };
    const envelope = await encryptConfigBackupPayload(passphrase, JSON.stringify(payload));
    return new TextEncoder().encode(`${JSON.stringify(envelope, null, 2)}\n`);
  };

  /** 先校验整个载荷，目标设备的连接快照只在本次写入时读取，不从备份恢复版本。 */
  const importBytes = async (
    passphrase: string,
    bytes: Uint8Array,
  ): Promise<ConfigBackupImportResult> => {
    const envelope = parseConfigBackupEnvelope(new TextDecoder().decode(bytes));
    const plaintext = await decryptConfigBackupPayload(passphrase, envelope);
    let payload: ConfigBackupPayload;
    try {
      payload = JSON.parse(plaintext) as ConfigBackupPayload;
    } catch {
      throw codedError(
        CONFIG_BACKUP_INVALID_PACKAGE_ERROR_CODE,
        "Backup payload is not valid JSON",
      );
    }
    if (payload.kind !== CONFIG_BACKUP_PAYLOAD_KIND || typeof payload.exportedAt !== "string") {
      throw codedError(CONFIG_BACKUP_INVALID_PACKAGE_ERROR_CODE, "Backup payload kind is unknown");
    }

    const parsedPatch = appSettingsPatchSchema.parse(
      pickPortableSettings(payload.settings as AppSettings),
    );
    const { providerFamilyDomain, ...restPatch } = parsedPatch;
    // 供应商格式不受支持时须在设置落盘前失败，避免只恢复一半。
    const decoded = payload.providerConfig
      ? decodeProviderConfigFile(payload.providerConfig)
      : null;
    const patch = {
      ...restPatch,
      ...(providerFamilyDomain ? { providerFamilyDomain } : {}),
    } as Partial<AppSettings>;
    // 当前版本即使没有账号也会导出空映射。旧包缺少连接字段时不改变本机的选择。
    if (Object.hasOwn(patch, "providerFamilyConnectionSelections")) {
      const expected = accountSettingsSnapshot(await options.settingService.get());
      await options.settingService.update(patch, expected);
    } else {
      await options.settingService.update(patch);
    }

    const restoredProviders = decoded !== null;
    if (decoded) {
      await options.personalRepository.update(() => decoded);
    }

    log.info("imported config backup", {
      exportedAt: payload.exportedAt,
      restoredProviders,
    });
    return {
      restoredSettings: true,
      restoredProviders,
      exportedAt: payload.exportedAt,
    };
  };

  return {
    async exportEncryptedBackup(passphrase) {
      const bytes = await buildEncryptedBytes(passphrase);
      return {
        bytesBase64: bytesToBase64(bytes),
        suggestedName: CONFIG_BACKUP_DEFAULT_FILENAME,
      };
    },

    async importEncryptedBackup(passphrase, bytesBase64) {
      return importBytes(passphrase, base64ToBytes(bytesBase64));
    },

    async importFromLocalPath(passphrase, path) {
      const bytes = await readFile(path);
      return importBytes(passphrase, bytes);
    },

    async testWebdav(connection) {
      return webdav.test(connection);
    },

    async uploadToWebdav(passphrase, connection, overwrite) {
      const bytes = await buildEncryptedBytes(passphrase);
      const remoteUrl = await webdav.upload(connection, bytes, overwrite);
      return { remoteUrl };
    },

    async downloadFromWebdav(passphrase, connection) {
      const bytes = await webdav.download(connection);
      return importBytes(passphrase, bytes);
    },
  };
}

export function createUnsupportedConfigBackupService(): IConfigBackupService {
  const fail = async (): Promise<never> => {
    throw codedError(
      CONFIG_BACKUP_LOCAL_ONLY_ERROR_CODE,
      "Config backup is only available on the local host",
    );
  };
  return {
    exportEncryptedBackup: fail,
    importEncryptedBackup: fail,
    importFromLocalPath: fail,
    testWebdav: fail,
    uploadToWebdav: fail,
    downloadFromWebdav: fail,
  };
}
