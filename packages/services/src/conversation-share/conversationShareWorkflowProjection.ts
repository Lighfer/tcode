import type { ShareWorkflowPayload } from "@tcode/shared";
import type {
  ConversationRow,
  WireConversationRow,
  ToolCallCreateWorkflowCausalityGraph,
} from "@tcode/shared/tcode-protocol-v4";

// 这些投影只描述分享快照，不读取运行目录或保留原会话的可执行对象。
export interface ShareContentDraft {
  version?: 1 | 2;
  entityId: string;
  productTurnId: string;
  capturedAt: number;
  payload: ShareWorkflowPayload;
}
export interface ShareWorkflowSource {
  row: WireConversationRow;
  runId?: string;
  name: string;
  graph?: ToolCallCreateWorkflowCausalityGraph;
  completion: boolean;
  summary?: string;
  duration?: number;
}
export const WORKFLOW_FALLBACK_PREFIX = "workflow-share-fallback-";
/** 合成摘要只用于展示，不能把产物标题再解释为工作区文件引用。 */
export function isWorkflowShareFallbackRow(row: ConversationRow): boolean {
  return (
    row.kind === "assistantText" && Boolean(row.entityId?.startsWith(WORKFLOW_FALLBACK_PREFIX))
  );
}
/** 只保留明确允许分享的字段，不把上游新增的内部状态顺带发布。 */
export function pick(value: object, keys: readonly string[]): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(value).filter(([key, entry]) => keys.includes(key) && entry !== undefined),
  );
}
