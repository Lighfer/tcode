/** 自暂停只消费执行器的当前调度身份，不提供任意任务暂停入口。 */
import {
  CoreErrorType,
  createCoreError,
  CronPauseSelfInputSchema,
  CronPauseSelfInputJsonSchema,
  CronPauseSelfOutputJsonSchema,
  CronPauseSelfOutputSchema,
  type CronPauseSelfOutput,
} from "@tcode/contracts";
import type { ToolHandler, ToolEntry } from "../types.js";
import {
  assertAutomationPort,
  cronResultBudget,
  cronTimeout,
  CRON_TOOL_TIMEOUT_MS,
  CRON_MODEL_BYTES,
} from "./cron-policy.js";
export const cronPauseSelfHandler: ToolHandler = async (input, context) => {
  // 暂停目标只来自 executor 注入的本轮 automationId：没有身份就没有可暂停的任务，
  // 普通用户轮、只有 denylist / queryId 兜底信号的轮都落在这里。先校验身份再解析输入，
  // 保证任何路径都不会用模型输入或任务元数据反推目标。
  const automationId = context.automationId?.trim();
  if (!automationId) {
    throw createCoreError(
      CoreErrorType.PermissionDenied,
      "CronPauseSelf is only available while running a scheduled automation.",
      {
        context: {
          toolCallId: context.toolCallId,
          toolName: "CronPauseSelf",
        },
        recoverable: false,
        retryable: false,
      },
    );
  }
  CronPauseSelfInputSchema.parse(input);
  assertAutomationPort(context, "CronPauseSelf");
  if (!context.automationPort.pause) {
    throw createCoreError(CoreErrorType.ConfigurationError, "当前自动化端口不支持自暂停", {
      recoverable: false,
    });
  }

  const paused = await context.automationPort.pause({ id: automationId });
  return {
    paused,
    id: automationId,
    message: paused
      ? `已暂停自动化任务 ${automationId}，用户恢复前不再按计划运行。`
      : `自动化任务 ${automationId} 当前未启用或已经结束，本次未改变状态。`,
  } satisfies CronPauseSelfOutput;
};

export const cronPauseSelfToolEntry: ToolEntry = {
  capability: "Pause the scheduled automation that triggered the current run",
  metadata: {
    name: "CronPauseSelf",
    description:
      "Pause the scheduled automation that triggered the current run so it stops running on schedule until the user resumes it. It only targets the automation of this run, takes no input, and cannot change the automation definition.",
    modelInstructions: [
      "Call this only when the stop condition written in the automation prompt is met.",
      "Do not call it to skip a single run; finish the run normally instead.",
      "After pausing, briefly tell the user the automation was paused and why.",
    ],
    readOnly: false,
    destructive: false,
    concurrentSafe: false,
    timeoutMs: CRON_TOOL_TIMEOUT_MS,
    maxOutputBytes: CRON_MODEL_BYTES,
    sideEffectScope: "workspace",
    riskLevel: "low",
    needsApproval: false,
  },
  handler: cronPauseSelfHandler,
  inputSchema: CronPauseSelfInputJsonSchema,
  outputSchema: CronPauseSelfOutputJsonSchema,
  runtimeInputSchema: CronPauseSelfInputSchema,
  runtimeOutputSchema: CronPauseSelfOutputSchema,
  permission: {
    permission: "automation.pause",
    reason: "CronPauseSelf only pauses the automation that triggered the current run",
    riskLevel: "low",
    sideEffectScope: "workspace",
    needsApproval: false,
    patternSources: ["toolName"],
    alwaysAllowPatternSources: ["toolName"],
    denyPriority: "beforeAsk",
  },
  resultBudget: cronResultBudget,
  timeout: cronTimeout,
  cancellation: {
    supported: true,
    cleanup: "none",
    userVisibleMessage: "自动化任务暂停前操作已取消",
  },
  trace: {
    required: true,
    propagateToAdapters: false,
    recordInput: "summary",
    recordOutput: "summary",
  },
};
