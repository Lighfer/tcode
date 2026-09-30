import { randomBytes } from "node:crypto";
import type { ICredentialService } from "../credential/credential.js";

export const CONVERSATION_SHARE_DEVICE_TOKEN_KEY = "conversationsharedevicetoken";

const DEVICE_TOKEN_PATTERN = /^[A-Za-z0-9._~-]{32,512}$/u;

/**
 * 会话分享的设备令牌提供者。
 *
 * 分享服务没有账号体系，只把令牌当作所有者标识：首次使用时在本机凭据存储里生成 256 位随机令牌，
 * 之后一直复用，因此同一台设备发布的私有分享始终能被同一台设备再次访问。
 * 并发的首次调用共享同一次加载/生成，避免竞态下产生两个不同的令牌。
 */
export function createConversationShareDeviceTokenProvider(
  credentialService: Pick<ICredentialService, "load" | "save">,
): () => Promise<string> {
  let pending: Promise<string> | undefined;

  const loadOrCreate = async (): Promise<string> => {
    const stored = (await credentialService.load(CONVERSATION_SHARE_DEVICE_TOKEN_KEY))?.trim();
    if (stored && DEVICE_TOKEN_PATTERN.test(stored)) return stored;
    const created = randomBytes(32).toString("hex");
    await credentialService.save(CONVERSATION_SHARE_DEVICE_TOKEN_KEY, created);
    return created;
  };

  return () => {
    pending ??= loadOrCreate().catch((error: unknown) => {
      pending = undefined;
      throw error;
    });
    return pending;
  };
}
