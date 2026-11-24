import {
  createLegacyCredentialCipher,
  type CredentialCipher,
} from "@tcode/shared/credential-security";

export type TCodeCredentialCipher = CredentialCipher;

export interface TCodeCredentialCipherOptions {
  env?: Record<string, string | undefined>;
}

/** 仅兼容旧格式；正式凭据仓库默认使用系统安全存储。 */
export function createTCodeCredentialCipher(
  options: TCodeCredentialCipherOptions = {},
): TCodeCredentialCipher {
  return createLegacyCredentialCipher(options.env);
}

export function isEncryptedTCodeCredentialValue(value: string): boolean {
  return value.startsWith("enc:");
}
