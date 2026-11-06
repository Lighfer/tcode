// 设置页「电脑控制」：插件已启用但运行时校验失败时，说明失败原因。
// 约定见 computerUseRuntimeStatus.spec.md：事实来源是 Host，这里只展示最近一次投影；
// 只有 unavailable 才显示，不替用户关闭开关、重装插件或升级客户端。
import { CircleAlert, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button.js";
import { useComputerUseRuntimeStatus } from "@/hooks/useComputerUseRuntimeStatus.js";
import { useTCodeIntl } from "@/i18n/IntlProvider.js";
import { describeComputerUseRuntimeFailure } from "@/lib/computerUseRuntimeFailure.js";

export function ComputerUseRuntimeNotice({
  workspacePath,
  workspaceIdentity,
  refreshKey,
}: {
  workspacePath: string | null | undefined;
  workspaceIdentity?: string;
  /** 插件版本、安装包状态等变化时随之变化，触发重新查询。 */
  refreshKey: string;
}) {
  const { intl } = useTCodeIntl();
  const { status, checking, recheck } = useComputerUseRuntimeStatus({
    workspacePath,
    workspaceIdentity,
    refreshKey,
  });

  if (status?.state !== "unavailable") return null;
  const reason = describeComputerUseRuntimeFailure(status.failure);

  return (
    <div
      role="note"
      data-testid="computer-use-runtime-notice"
      data-failure-code={status.failure.code}
      // 窗口最窄 480px：说明区保持可读宽度，放不下时「重新检测」换到说明下方，而不是挤窄文字。
      className="flex w-full flex-wrap items-start justify-between gap-x-3 gap-y-2 rounded-xl border border-warning/30 bg-warning/10 px-4 py-3 text-ui-base text-foreground"
    >
      <div className="flex min-w-0 flex-1 basis-60 items-start gap-3">
        <CircleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
        <div className="min-w-0 flex-1 space-y-1">
          <p className="text-ui-base font-medium text-foreground">
            {intl.formatMessage({ id: "settings.computerUse.runtime.title" })}
          </p>
          <p
            className="text-ui-sm text-foreground-subtle"
            data-testid="computer-use-runtime-reason"
          >
            {intl.formatMessage({ id: reason.id }, reason.values)}
          </p>
        </div>
      </div>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="shrink-0"
        disabled={checking}
        data-testid="computer-use-runtime-recheck"
        onClick={recheck}
      >
        <RefreshCw className="size-3" aria-hidden="true" />
        {intl.formatMessage({
          id: checking
            ? "settings.computerUse.runtime.rechecking"
            : "settings.computerUse.runtime.recheck",
        })}
      </Button>
    </div>
  );
}
