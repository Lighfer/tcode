import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { SettingsStore } from "../store/settings.js";

const SIGNING_SECRET_SETTING_KEY = "share.signing_secret";

/**
 * 附件下载地址与导入授权的签名器。密钥首次使用时随机生成并保存在数据库里，
 * 因此重启后已签发且未过期的地址依然有效，撤销分享则由分享记录被删除来使地址失效。
 */
export class ArtifactUrlSigner {
  private constructor(private readonly secret: Buffer) {}

  static fromSettings(settings: SettingsStore): ArtifactUrlSigner {
    let secretHex = settings.getJson<string | null>(SIGNING_SECRET_SETTING_KEY, null);
    if (!secretHex) {
      secretHex = randomBytes(32).toString("hex");
      settings.setJson(SIGNING_SECRET_SETTING_KEY, secretHex);
    }
    return new ArtifactUrlSigner(Buffer.from(secretHex, "hex"));
  }

  private mac(...parts: Array<string | number>): Buffer {
    return createHmac("sha256", this.secret).update(parts.join("\n")).digest();
  }

  signArtifact(code: string, artifactId: string, expiresAt: number): string {
    return this.mac("artifact", code, artifactId, expiresAt).toString("base64url");
  }

  verifyArtifact(code: string, artifactId: string, expiresAt: number, signature: string): boolean {
    const expected = this.mac("artifact", code, artifactId, expiresAt);
    const actual = Buffer.from(signature, "base64url");
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  }

  /** 同一分享码与请求 ID 恒得到同一个导入授权 ID，重试导入时保持幂等。 */
  importGrantId(code: string, clientRequestId: string): string {
    return this.mac("import-grant", code, clientRequestId).toString("base64url").slice(0, 32);
  }
}
