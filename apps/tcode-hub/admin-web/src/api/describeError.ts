import type { MessageKey } from "../i18n/zh.js";
import type { Translate } from "../i18n/translate.js";
import { ApiError } from "./client.js";

const SUMMARY_KEY_BY_STATUS: Readonly<Record<number, MessageKey>> = {
  400: "error.invalid",
  401: "error.unauthorized",
  403: "error.forbidden",
  404: "error.notFound",
  409: "error.conflict",
  413: "error.tooLarge",
  422: "error.unprocessable",
  429: "error.tooManyRequests",
};

/** 概述已足够说明原因的状态：登录失效与限流，不再附加服务端详情。 */
const SUMMARY_ONLY_STATUSES: ReadonlySet<number> = new Set([401, 429]);

/**
 * 把异常转成界面文案：概述按界面语言翻译，服务端给出的具体原因（中文）作为详情附在后面。
 */
export function describeError(error: unknown, t: Translate): string {
  if (!(error instanceof ApiError)) {
    return t("error.withDetail", {
      summary: t("error.generic"),
      detail: error instanceof Error ? error.message : String(error),
    });
  }
  if (error.status === 0) return t("error.network");
  const summary = t(
    SUMMARY_KEY_BY_STATUS[error.status] ?? (error.status >= 500 ? "error.server" : "error.generic"),
  );
  if (SUMMARY_ONLY_STATUSES.has(error.status) || !error.message) return summary;
  return t("error.withDetail", { summary, detail: error.message });
}
