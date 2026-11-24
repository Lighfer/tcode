import type { TCodeModelTrajectoryRecord, TCodeModelTrajectoryUsage } from "@tcode/services";
import { useTCodeIntl } from "@/i18n/IntlProvider.js";
import { formatTrajectoryClockTime, formatTrajectoryDuration } from "@/ModelTrajectoryFormat.js";

type IntlShape = ReturnType<typeof useTCodeIntl>["intl"];

export function TrajectoryRowDivider() {
  return <div data-trajectory-row-divider="" className="col-span-full h-px bg-border/50" />;
}

/** 展示单次模型调用的 Token 用量、耗时与起止时间元信息。 */
export function CallMetadata({
  record,
  usage,
}: {
  record: TCodeModelTrajectoryRecord;
  usage?: TCodeModelTrajectoryUsage;
}) {
  // token 数与时间按界面语言格式化（不跟系统语言）
  const { locale } = useTCodeIntl();
  const items: Array<{ text: string; title?: string }> = [];
  if (typeof usage?.inputTokens === "number") {
    items.push({ text: `IN ${usage.inputTokens.toLocaleString(locale)}` });
  }
  if (typeof usage?.outputTokens === "number") {
    items.push({ text: `OUT ${usage.outputTokens.toLocaleString(locale)}` });
  }
  if (typeof record.durationMs === "number") {
    items.push({ text: formatTrajectoryDuration(record.durationMs) });
  }
  items.push({
    text: formatTrajectoryClockTime(record.startedAt, locale),
    title: record.startedAt,
  });

  return (
    <span
      data-trajectory-call-metadata=""
      className="ml-auto flex shrink-0 items-center gap-1 font-mono text-ui-xs text-foreground-subtlest"
    >
      {items.map((item, index) => (
        <span key={`${item.text}:${index}`} title={item.title}>
          {index > 0 ? "· " : ""}
          {item.text}
        </span>
      ))}
    </span>
  );
}

/** 将模型结束原因映射为当前语言下的简短标签。 */
export function finishReasonLabel(reason: string, intl: IntlShape): string {
  switch (reason.toLowerCase().replaceAll("_", "-")) {
    case "stop":
      return intl.formatMessage({ id: "modelTrajectory.finish.stop" });
    case "tool-call":
    case "tool-calls":
      return intl.formatMessage({ id: "modelTrajectory.finish.toolCalls" });
    case "length":
      return intl.formatMessage({ id: "modelTrajectory.finish.length" });
    case "content-filter":
      return intl.formatMessage({ id: "modelTrajectory.finish.contentFilter" });
    default:
      return reason;
  }
}
