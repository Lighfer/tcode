/** 个人配置保留 HTTPS；HTTP 仅放行当前 Hub 的规范图片缓存路径。 */
export function isTrustedImageUrl(url: string | undefined, hubOrigin?: string): url is string {
  if (typeof url !== "string") return false;
  try {
    const parsed = new URL(url);
    if (parsed.username || parsed.password) return false;
    if (parsed.protocol === "https:") return true;
    return Boolean(
      hubOrigin &&
      parsed.protocol === "http:" &&
      parsed.origin === new URL(hubOrigin).origin &&
      !parsed.search &&
      !parsed.hash &&
      /^\/marketplace\/official-assets\/[a-f0-9]{64}\.(png|jpe?g|webp|ico)$/u.test(parsed.pathname),
    );
  } catch {
    return false;
  }
}
