const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** 通过 http 访问非回环地址时，令牌与会话在网络上是明文，登录页据此给出提示。 */
export function isPlaintextRemoteOrigin(location: { protocol: string; hostname: string }): boolean {
  return location.protocol === "http:" && !LOOPBACK_HOSTS.has(location.hostname);
}
