import {
  buildTCodeProductUserAgent,
  normalizeTCodeSourceHeaderValue,
  TCODE_VERSION,
} from "@tcode/shared";

export function modelProductUserAgent(
  headers: Readonly<Record<string, string>>,
  env: Readonly<Record<string, string | undefined>>,
): string {
  const configured = Object.entries(headers).find(
    ([key]) => key.toLowerCase() === "user-agent",
  )?.[1];
  const version =
    normalizeTCodeSourceHeaderValue(env.TCODE_APP_VERSION) ??
    /^TCode\/([^\s]+)/u.exec(configured ?? "")?.[1] ??
    TCODE_VERSION;
  return `TCode/${version}`;
}

/** SDK 会添加自己的 User-Agent；在真正发送前保证产品标识，避免默认值被覆盖。 */
export function createModelProductIdentityFetch(
  base: typeof globalThis.fetch,
  userAgent: string,
): typeof globalThis.fetch {
  return async (input, init) => {
    const headers = new Headers(input instanceof Request ? input.headers : undefined);
    new Headers(init?.headers).forEach((value, key) => headers.set(key, value));
    headers.set(
      "User-Agent",
      buildTCodeProductUserAgent(userAgent.slice("TCode/".length), headers.get("user-agent")),
    );
    return base(input, { ...init, headers });
  };
}
