import type { TCodeTaskRuntimeStatus } from "@tcode/shared";

type ChatPlaceholderMessageKey =
  | "chat.placeholder.newTask"
  | "chat.placeholder.newTaskMobile"
  | "chat.placeholder.followUpAsk"
  | "chat.placeholder.followUpQueue"
  | "chat.placeholder.followUpGuide";

export function resolveChatPlaceholderKey(options: {
  hasHistoryMessages: boolean;
  isTaskProcessing: boolean;
  compactNewTask?: boolean;
  followupDelivery?: "queue" | "guide";
}): ChatPlaceholderMessageKey {
  const { compactNewTask = false, hasHistoryMessages, isTaskProcessing } = options;

  // 按语义分流：
  // 1) 无历史 -> newTask
  // 2) 有历史且空闲 -> followUpAsk
  // 3) 处理中按实际投递语义分流；旧逻辑忽略引导设置，始终误提示排队。
  if (!hasHistoryMessages) {
    return compactNewTask ? "chat.placeholder.newTaskMobile" : "chat.placeholder.newTask";
  }

  return isTaskProcessing
    ? options.followupDelivery === "guide"
      ? "chat.placeholder.followUpGuide"
      : "chat.placeholder.followUpQueue"
    : "chat.placeholder.followUpAsk";
}

export function shouldDeferChatPlaceholder(options: {
  hasBoundTask: boolean;
  taskStatus: TCodeTaskRuntimeStatus;
}): boolean {
  const { hasBoundTask, taskStatus } = options;

  // Bugfix: 切换历史 task 时会先经历 creating/restoring，再补齐消息和运行态。
  // 这段过渡期如果继续渲染 placeholder，会出现“追问 -> 新任务 -> 追问”的闪变。
  // 这里在任务进入可交互态前先隐藏 placeholder，等 runtime 就绪后再显示。
  return hasBoundTask && (taskStatus === "creating" || taskStatus === "restoring");
}
