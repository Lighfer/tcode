import { toast, type ToastOptions } from "@/components/ui/toast.js";
import type { IntlInstance } from "@/i18n/IntlProvider.js";

/** 连续保存、删除或启停时只保留一条提示。 */
export const MCP_APPLIES_TO_NEW_TASKS_TOAST_KEY = "settings-mcp-applies-to-new-tasks";

const MCP_APPLIES_TO_NEW_TASKS_TOAST_DURATION_MS = 6_000;

/**
 * 构造“MCP 配置只对之后新建的任务生效”的提示。
 *
 * 任务在创建时固定自己的 MCP 服务器配置，设置页的修改不会进入已创建的任务；
 * 这里只说明生效范围，规则见 mcpApplyScope.spec.md。
 */
export function buildMcpAppliesToNewTasksToast(intl: IntlInstance): {
  message: string;
  options: ToastOptions;
} {
  const title = intl.formatMessage({ id: "settings.mcp.appliesToNewTasks.title" });
  const description = intl.formatMessage({ id: "settings.mcp.appliesToNewTasks.description" });

  return {
    // Toast 以首个换行拆分标题与正文。
    message: `${title}\n${description}`,
    options: {
      variant: "info",
      durationMs: MCP_APPLIES_TO_NEW_TASKS_TOAST_DURATION_MS,
      dedupeKey: MCP_APPLIES_TO_NEW_TASKS_TOAST_KEY,
    },
  };
}

/** 在 MCP 服务器的保存、删除、启用或停用成功之后调用。 */
export function notifyMcpAppliesToNewTasks(intl: IntlInstance): void {
  const { message, options } = buildMcpAppliesToNewTasksToast(intl);
  toast(message, options);
}
