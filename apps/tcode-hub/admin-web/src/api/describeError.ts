import { ApiError } from "./client.js";

const SUMMARY_BY_STATUS: Readonly<Record<number, string>> = {
  400: "请求不合法",
  401: "登录已失效，请重新登录",
  403: "请求被拒绝",
  404: "目标不存在",
  409: "与现有内容冲突",
  413: "内容超过大小上限",
  422: "校验未通过",
  429: "请求过于频繁，请稍后再试",
};

/** 概述已足够说明原因的状态：登录失效与限流，不再附加服务端详情。 */
const SUMMARY_ONLY_STATUSES: ReadonlySet<number> = new Set([401, 429]);

function withDetail(summary: string, detail: string): string {
  return `${summary}：${detail}`;
}

/** 把异常转成界面文案：概述由状态码决定，服务端给出的具体原因（中文）作为详情附在后面。 */
export function describeError(error: unknown): string {
  if (!(error instanceof ApiError)) {
    return withDetail("操作失败", error instanceof Error ? error.message : String(error));
  }
  if (error.status === 0) return "无法连接到 Hub，请检查网络后重试";
  const summary =
    SUMMARY_BY_STATUS[error.status] ?? (error.status >= 500 ? "Hub 内部错误" : "操作失败");
  if (SUMMARY_ONLY_STATUSES.has(error.status) || !error.message) return summary;
  return withDetail(summary, error.message);
}
