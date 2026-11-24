import { z } from "zod";

// timelineMarker。
// compact.status=cancelled 表示 auto compact 被 stop；失败终态为 failed。
export const timelineMarkerPayloadSchema = z.union([
  z.object({
    type: z.literal("compact"),
    origin: z.enum(["manual", "auto"]),
    status: z.enum(["running", "success", "failed", "noop", "cancelled"]),
    tokensBefore: z.number().optional(),
    tokensAfter: z.number().optional(),
    summaryRef: z.string().optional(),
  }),
  // 出现在 child 会话首部（forkTimelineIsBoundary）。
  z.object({
    type: z.literal("forkNotice"),
    parentSessionId: z.string(),
    parentRowId: z.number(),
  }),
  // 出现在 parent（可选展示）。
  z.object({
    type: z.literal("forkCreated"),
    childSessionId: z.string(),
    atRowId: z.number(),
  }),
  z.object({
    type: z.literal("modelChange"),
    fromProvider: z.string(),
    fromModel: z.string(),
    toProvider: z.string(),
    toModel: z.string(),
    toThought: z.string(),
  }),
  z.object({
    type: z.literal("modelChange"),
    // 显式 ∅→X 模型边界没有来源；never 保证两个来源字段不能只出现一个，
    // 避免 renderer 接收到半个 provider/model 元组。
    fromProvider: z.never().optional(),
    fromModel: z.never().optional(),
    toProvider: z.string(),
    toModel: z.string(),
    toThought: z.string(),
  }),
  // 受管 worktree 的创建结果，出现在 worktree 任务第一轮（docs/git/worktree.md §6.6.4）。
  z.object({
    type: z.literal("worktreeCreated"),
    path: z.string(),
    sha: z.string(),
    ref: z.string().nullable(),
    output: z.string(),
  }),
  z.object({
    type: z.literal("goalSet"),
    objective: z.string(),
    previousObjective: z.string().optional(),
  }),
  z.object({
    type: z.literal("goalVerify"),
    iteration: z.number(),
    outcome: z.enum(["running", "pass", "notSatisfied", "failed"]),
    detail: z.string().optional(),
  }),
  z.object({
    type: z.literal("retryNotice"),
    attempt: z.number(),
    reasonCode: z.string(),
  }),
  // workspace 域动作在时间线上的回执。
  z.object({
    type: z.literal("checkpointRestored"),
    checkpointId: z.string(),
  }),
]);
export type TimelineMarkerPayload = z.infer<typeof timelineMarkerPayloadSchema>;

/**
 * marker 泳道：
 * 落位语义由 CLI 投影裁决，UI 只按 lane 装配、不得按 marker type 自行推断。
 * - assistantWork：assistant 工作活动（compact），进「已工作」折叠组；
 * - turnTailBoundary：轮尾边界（goalVerify/forkNotice），留轮结尾不折叠；
 * - lightBoundary：轮顶轻边界（modelChange），渲染在 user 输入之前。
 * optional = 老 snapshot 兼容（缺省时 UI 按 marker type 回落映射）。
 */
export const timelineMarkerLaneSchema = z.enum([
  "assistantWork",
  "turnTailBoundary",
  "lightBoundary",
]);
export type TimelineMarkerLane = z.infer<typeof timelineMarkerLaneSchema>;
