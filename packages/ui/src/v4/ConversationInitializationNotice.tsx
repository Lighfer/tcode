import type { RuntimeInitialization } from "@tcode/shared/tcode-protocol-v4";
import { Button } from "@/components/ui/button.js";
import { useTCodeIntl } from "@/i18n/IntlProvider.js";

/** 只投影原初始化事实；缺字段兼容旧发送端，不以MCP连接数量推断ready。 */
export function isConversationRuntimeBlocked(
  initialization: RuntimeInitialization | undefined,
): boolean {
  return initialization !== undefined && initialization.status !== "ready";
}

/** 初始化中保持原布局；失败才显示原订阅重试入口，不持有另一份运行状态。 */
export function ConversationInitializationNotice({
  initialization,
  onRetry,
}: {
  initialization: RuntimeInitialization | undefined;
  onRetry?: () => void;
}) {
  const { intl } = useTCodeIntl();
  if (initialization?.status !== "failed") return null;
  return (
    <div
      data-testid="v4-session-initialization"
      role="alert"
      className="mb-2 flex w-full flex-wrap items-center gap-2 rounded-lg border border-card-border bg-card px-3 py-2 text-ui-base text-foreground-subtle"
    >
      <span className="min-w-0 flex-1">
        {intl.formatMessage({ id: "chat.initialization.failed" })}
      </span>
      {onRetry ? (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          data-testid="v4-session-initialization-retry"
          onClick={onRetry}
        >
          {intl.formatMessage({ id: "chat.initialization.retry" })}
        </Button>
      ) : null}
    </div>
  );
}
