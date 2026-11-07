type FormatMessage = (id: string, values?: Record<string, string>) => string;

/** 界面能识别并换成中文说明的底层失败。 */
type ServiceFailure = { kind: "plugin_not_found"; pluginId: string } | { kind: "unreachable" };

const PLUGIN_NOT_FOUND_PATTERN = /^Plugin not found:\s*(\S+)/u;

/**
 * 连不上服务的底层原文：Node fetch 的 “fetch failed”、Chromium 的 net::ERR_*、
 * 以及 socket 层的错误码。只匹配“没有建立连接”这一类，HTTP 状态码错误不在此列。
 */
const UNREACHABLE_PATTERN =
  /^(?:Error:\s*)?fetch failed$|Failed to fetch|net::ERR_(?:CONNECTION_(?:REFUSED|RESET|TIMED_OUT|CLOSED)|NAME_NOT_RESOLVED|INTERNET_DISCONNECTED|ADDRESS_UNREACHABLE|TIMED_OUT|NETWORK_CHANGED)|ECONNREFUSED|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|getaddrinfo|socket hang up/iu;

/** 判断底层错误文本属于哪一类可识别失败；无法识别时返回 null，调用方保持原文。 */
export function classifyServiceFailure(message: string): ServiceFailure | null {
  const text = message.trim();

  const pluginNotFound = PLUGIN_NOT_FOUND_PATTERN.exec(text);
  if (pluginNotFound?.[1]) {
    return { kind: "plugin_not_found", pluginId: pluginNotFound[1] };
  }

  if (UNREACHABLE_PATTERN.test(text)) {
    return { kind: "unreachable" };
  }

  return null;
}

/**
 * 把宿主返回的英文失败原文换成中文说明。
 * 只替换能确认含义的两类（插件未安装、服务连不上）；其余错误保持底层原文，避免掩盖真实原因。
 */
export function describeServiceFailure(message: string, formatMessage: FormatMessage): string {
  const failure = classifyServiceFailure(message);
  if (!failure) {
    return message;
  }

  return failure.kind === "plugin_not_found"
    ? formatMessage("serviceFailure.pluginNotFound", { pluginId: failure.pluginId })
    : formatMessage("serviceFailure.unreachable");
}
