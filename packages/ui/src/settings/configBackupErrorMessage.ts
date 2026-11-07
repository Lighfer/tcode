import {
  CONFIG_BACKUP_DECRYPT_ERROR_CODE,
  CONFIG_BACKUP_INVALID_PACKAGE_ERROR_CODE,
  CONFIG_BACKUP_MIN_PASSPHRASE_LENGTH,
  CONFIG_BACKUP_PASSPHRASE_TOO_SHORT_ERROR_CODE,
} from "@tcode/shared";

type FormatMessage = (id: string, values?: Record<string, string | number>) => string;

/** 备份服务抛出的带 code 错误，code 随进程间调用一并传回。 */
const CODE_TO_MESSAGE_ID: Readonly<Record<string, string>> = {
  [CONFIG_BACKUP_DECRYPT_ERROR_CODE]: "settings.configBackup.error.decrypt",
  [CONFIG_BACKUP_INVALID_PACKAGE_ERROR_CODE]: "settings.configBackup.error.invalidPackage",
  [CONFIG_BACKUP_PASSPHRASE_TOO_SHORT_ERROR_CODE]: "settings.configBackup.passphraseTooShort",
};

/**
 * 把配置备份失败的原因换成中文说明。
 * 备份服务的错误原文是英文，直接拼进“导入失败: …”会让提示半中半英；
 * 已知 code 用稳定的中文说明，其余错误（磁盘、网络等）保持底层原文，避免掩盖真实原因。
 */
export function resolveConfigBackupErrorDescription(
  error: unknown,
  formatMessage: FormatMessage,
): string {
  const code =
    error && typeof error === "object" && "code" in error
      ? (error as { code?: unknown }).code
      : undefined;
  const messageId = typeof code === "string" ? CODE_TO_MESSAGE_ID[code] : undefined;
  if (messageId) {
    return formatMessage(messageId, { min: CONFIG_BACKUP_MIN_PASSPHRASE_LENGTH });
  }

  return error instanceof Error ? error.message : String(error);
}
