import type { UsePluginUiHostInput } from "./pluginUiHostTypes.js";
import type { PluginUiHostController } from "../app/pluginUiHostController.js";

type ToolFeed = Pick<
  UsePluginUiHostInput,
  "toolCallId" | "toolInput" | "toolResult" | "toolCancelled"
>;

/** 将原投影的工具增量投递给当前controller；只记录投递指纹，不建立任务或消息缓存。 */
export function createPluginUiPageToolFeed(input: {
  latest: { current: UsePluginUiHostInput };
  controller(): PluginUiHostController | null;
  disposed(): boolean;
  activity(): void;
}): (next: ToolFeed) => void {
  let lastFeed = "",
    activityFeed = "";
  return (next) => {
    if (input.disposed()) return;
    const activityKey = JSON.stringify([
      next.toolCallId,
      Boolean(next.toolResult),
      next.toolCancelled,
    ]);
    if (next.toolCallId && activityKey !== activityFeed) {
      activityFeed = activityKey;
      input.activity();
    }
    input.latest.current = {
      ...input.latest.current,
      toolCallId: next.toolCallId,
      toolInput: next.toolInput,
      toolResult: next.toolResult,
      toolCancelled: next.toolCancelled,
    };
    const feed = JSON.stringify([
      next.toolCallId,
      next.toolInput,
      next.toolResult,
      next.toolCancelled,
    ]);
    if (feed === lastFeed) return;
    lastFeed = feed;
    const controller = input.controller();
    if (next.toolInput) controller?.notifyToolInput({ arguments: next.toolInput });
    if (next.toolResult) controller?.notifyToolResult(next.toolResult);
    if (next.toolCancelled) controller?.notifyToolCancelled();
  };
}
