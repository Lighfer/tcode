import { createHash } from "node:crypto";

const TOKEN_PATTERN = /^[A-Za-z0-9._~-]{32,512}$/u;

/**
 * 从 Authorization 头得到所有者标识。令牌由客户端在本机生成，Hub 不签发也不校验来源，
 * 只把它的 SHA-256 摘要作为不透明的所有者 ID，数据库里不保留令牌原文。
 * 缺失或格式不符时返回 null，视为匿名访问。
 */
export function resolveOwnerId(authorization: string | undefined): string | null {
  const token = /^Bearer\s+(\S+)$/iu.exec(authorization?.trim() ?? "")?.[1];
  if (!token || !TOKEN_PATTERN.test(token)) return null;
  return createHash("sha256").update(token).digest("hex");
}
