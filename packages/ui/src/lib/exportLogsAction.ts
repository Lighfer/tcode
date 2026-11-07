import type { IPlatformService } from "@tcode/shared";
import type { IntlInstance } from "@/i18n/IntlProvider.js";
import { dismissToast, toast } from "@/components/ui/toast.js";

type ExportLogsResult = Awaited<ReturnType<IPlatformService["exportLogs"]>>;

/**
 * 导出结果对应的失败提示；成功或用户在确认框取消时返回 `null`。
 *
 * 取消是用户的选择，不是失败，优先于 `error` 判断。
 */
export function resolveExportLogsErrorMessage(
  result: ExportLogsResult,
  intl: IntlInstance,
): string | null {
  if (result.cancelled || result.success) {
    return null;
  }

  return intl.formatMessage(
    { id: "sidebar.exportLogs.error" },
    { error: result.error ?? "unknown" },
  );
}

export async function runExportLogsAction(
  platform: Pick<IPlatformService, "exportLogs">,
  intl: IntlInstance,
): Promise<void> {
  const pendingToastId = toast(intl.formatMessage({ id: "sidebar.exportLogs.pending" }), {
    durationMs: Number.POSITIVE_INFINITY,
  });

  try {
    const result = await platform.exportLogs();
    const errorMessage = resolveExportLogsErrorMessage(result, intl);
    if (errorMessage) {
      toast(errorMessage);
    }
  } catch (error) {
    toast(
      intl.formatMessage(
        { id: "sidebar.exportLogs.error" },
        { error: error instanceof Error ? error.message : String(error) },
      ),
    );
  } finally {
    dismissToast(pendingToastId);
  }
}
