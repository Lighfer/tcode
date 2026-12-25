import {
  MCP_APPS_APP_TOOLS_MAX_PER_INSTANCE,
  MCP_APPS_APP_TOOL_CALL_ID_MAX_CHARS,
  MCP_APPS_APP_TOOL_ERROR_MESSAGE_MAX_CHARS,
  mcpAppsAppToolCallResultSchema,
  mcpAppsAppToolDescriptorSchema,
} from "../mcp-apps/index.js";
export * from "../app-control/contract.js";
import { appControlProtocol, appControlCancelMethod } from "../app-control/contract.js";
export * from "./plugin-host-queries/contract.js";
import { mcpAppsSamplingParamsSchema, mcpAppsSamplingResultSchema } from "../mcp-apps/index.js";
import { mcpAppInstanceSchema } from "../mcp-apps/index.js";
import { DYNAMIC_WORKFLOW_MODES } from "../dynamic-workflow-feature.js";
import {
  databaseStartupErrorCodeSchema,
  databaseStartupErrorDetailsSchema,
  databaseMigrationFactsSchema,
} from "../database-startup.js";
/* oxlint-disable eslint(max-lines) -- TCode Protocol schema 需要单文件导出，方便 app 与 agent 共享同一份协议契约。 */
// ── 旧协议删除边界──────────────────────
// 剩余 ~257 个导出：旧 TCode Protocol 方法契约、请求/响应/事件 schema、
// session/workspace state snapshot 投影等（承重类型已迁 tcode-protocol-legacy-types.ts）。
// 已连根删除的死词（词表+schema+两侧实现）：session/steer、session/rewind、
// session/rewindCascade、session/previewFileRewind、session/applyFileRewind、
// prompt/enhance 全簇（含 promptEnhanceResult 通知）、plugins/marketplace/list；
// session/fork 客户端链已删（op+schema 留存 = v4 forkSessionAtMessage 钩子消费）。
// 消费者：services 旧栈（tcodeProtocolClient/tcodeAgent/tcodeAgentService/tcodeSession*）、
// CLI bootstrap 旧协议 server（tcode-protocol/server-operations、plugins、session-mapper 等）、
// UI 旧投影（tcodeSessionProjection 等读路径）。
// 上述旧协议 client/server 组删除时，本文件整体删除。
// 注：外部零消费 schema 多为存活 schema 联合的内部依赖，随宿主文件一起处理，勿单删。
import { bashOutputDisplaySchema } from "../bash-output-display.js";
// 后台详情共享精简的只读响应 schema，不携带命令或计时元数据。
export * from "../background-bash-output.js";
import { executionOutputPreviewSchema } from "../execution-output-preview.js";
import { z } from "zod";
export { workModeSchema, type WorkMode } from "../work-mode.js";
export * from "../process-diagnostic.js";
import { errorAttributionSchema } from "../tcode-protocol-v4/snapshot.js";
import { workflowLaunchMetaSchema } from "../tcode-protocol-v4/workflow-row-meta.js";
import { modelSelectionSchema } from "../model-selection.js";
import { completeModelPropertiesDataSchema } from "../model-config.js";
import { accountProviderUnavailableReasonSchema } from "../account-provider-state.js";
import { modelExecutionSchema } from "../model-execution.js";
import { APP_USAGE_RANGES, appUsageSnapshotSchema } from "../usage-stats.js";
// browser-use 命令/结果契约单一来源：agent 构造、协议校验和 main executor 共用同一 schema。
import { browserClientModeSchema, browserCommandSchema } from "../browser-use/commands.js";
import {
  browserBackendListResultSchema,
  browserSessionContextKindSchema,
} from "../browser-use/backend.js";
import { browserCommandResultSchema } from "../browser-use/result.js";
import { appToolSearchModeSchema } from "../app-runtime-preferences.js";
import {
  integratedTerminalShellSelectionSchema,
  replyLanguageSchema,
} from "../validationAppSettings.js";
import { tcodeTaskModeSchema } from "../tcode-task-mode-schema.js";
import { OFFICIAL_MCP_AUTH_PORT_FAILURE_REASONS } from "../official-mcp-auth.js";
import {
  tcodeDeliveryKindSchema,
  tcodeMessageVisibilitySchema,
  tcodeSyntheticUserMessageSourceSchema as legacyZcodeSyntheticUserMessageSourceSchema,
  tcodeWorkspaceRefSchema,
  tcodePermissionDecisionSchema,
  tcodePermissionResponseSchema,
  tcodePermissionUpdateSchema,
  tcodeSessionModeSchema,
  tcodeSessionStatusSchema,
  tcodeSessionKindSchema,
  tcodeSessionGoalSchema,
  tcodeSessionGoalVerificationSchema,
  tcodeSessionGoalVerificationTimelineSchema,
  tcodeInteractionRequestOriginSchema,
  tcodeToolStateSchema,
  tcodeSessionApiRetryStatusSchema,
  tcodeSessionContextUsageSchema,
  tcodeSessionInfoSchema,
  tcodeSessionRuntimeStateSchema,
  tcodeMessageWithPartsSchema,
  tcodeMessagePartSchema,
} from "../tcode-protocol-legacy-types.js";

export {
  hookExecutionProjectionSchema,
  hookInvocationRowSchema,
  type HookExecutionProjection,
  type HookInvocationRow,
} from "../tcode-protocol-v4/rows.js";

export const TCODE_PROTOCOL_NAME = "TCode Protocol" as const;
export const TCODE_PROTOCOL_VERSION = 1 as const;
// V4 wire 与 legacy 主协议并存；禁止为了 V4 physical framing 改写 legacy 版本。
export const TCODE_PROTOCOL_V4_WIRE_VERSION = 3 as const;
export const tcodeRuntimeCapabilitiesSchema = z.object({
  pluginDiscoveryUi: z.boolean().optional(),
  sessionLifecycleWorkspace: z.boolean().optional(),
  sessionDirectorySource: z.boolean().optional(),
  sessionWorkspaceRouting: z.boolean().optional(),
  independentPlanState: z.boolean().optional(),
  genUiContext: z.boolean().optional(),
  /**
   * CLI 支持"会话 cwd 与 workspace 不同"：createSession.cwd / worktreeCreation、
   * forkAssistant.targetCwd、按 Host 请求的 workspace key 冷恢复（docs/git/worktree.md §9.3）。
   * 旧 CLI 会静默丢弃这些字段，Host 据此决定是否开放 worktree 入口。
   */
  worktreeCwd: z.boolean().optional(),
  /**
   * CLI 认识 `{kind:"extension"}` 输入来源（sendText.source、createSession.firstInput.source）。
   * 旧 CLI 对 sendText 整条拒绝、对 firstInput 静默剥掉来源，Host 据此决定能否代扩展发消息。
   */
  extensionInputSource: z.boolean().optional(),
  /**
   * CLI 认识对话引用上的 comment / agent 字段（选区批注）。旧 CLI 的 quote schema 非 strict，
   * 会静默剥掉这两个字段：用户看到批注而模型收不到，所以 App 据此决定是否提供“批注”入口。
   */
  conversationQuoteComment: z.boolean().optional(),
  /**
   * CLI 认识 plugins/overview 的 includeExtensionSummary 参数，并按它在商店信息里带 extensionSummary
   * （docs/plugins/plugin-publishing.md §4.3）。参数与结果的 schema 都是 strict：旧 CLI 拒绝新参数，
   * 旧 services 拒绝新字段，所以 services 只在看到这一位时才要这个字段。
   */
  pluginExtensionSummary: z.boolean().optional(),
});
export const tcodeRuntimeCapabilitiesParamsSchema = z
  .object({
    hostCapabilities: z
      .object({
        sessionDirectorySource: z.boolean().optional(),
        sessionWorkspaceRouting: z.boolean().optional(),
      })
      .strict()
      .optional(),
  })
  .strict();
export const tcodeProtocolErrorCodes = {
  sessionUnavailable: -32004,
} as const;

const nonEmptyString = z.string().trim().min(1);
const jsonObjectSchema = z.record(z.string(), z.unknown());
const timestampMsSchema = z.number().int().nonnegative();
const protocolInstantSchema = z.union([timestampMsSchema, nonEmptyString, z.date()]);

// Tool result display 不受模型文本 budget 约束；Node REPL 图片必须在 Agent/App 协议边界
// 做严格限长，避免截图把 continuous 或 replayable 消息扩成无界载荷。
export const tcodeNodeReplImageToolResultDisplaySchema = z
  .object({
    kind: z.literal("node_repl_images"),
    images: z
      .array(
        z
          .object({
            base64: z
              .string()
              .min(1)
              .max(200 * 1024),
            mimeType: z.string().regex(/^image\/[a-z0-9.+-]+$/iu),
          })
          .strict(),
      )
      .min(1)
      .max(2),
    truncated: z.boolean().optional(),
    source: z.literal("browser_turn_end").optional(),
  })
  .strict();

// 同理：CreateWorkflow 的类型检查诊断也是 display 通道，必须在协议边界限长，
// 避免大量诊断把 continuous/replayable 消息扩成无界载荷。
// causalityGraph 在工具输出边界已限长，这里镜像同一组上界（与 v4 rows 保持一致）。
// 图的词汇表刻意很小：step 卡片 + actor 车道 + 一种箭头（runs after，`back` 只标回边）+
// 返回物标记。分析器的 kind / certainty / exact / region 不进载荷。
// 名字只在运行时成形（`` agent(`研究员${i + 1}`) ``）时静态能拿到的形状：第一个洞之前的
// 字面量（head）与最后一个洞之后的字面量（tail）。至少一个在场，两者都已 trim 且含实义字符。
// Bug 修复：这两个字段随 0a8b059f40 落进 contracts 与 v4 镜像，v3 这份漏改——.strict()
// 之下带插值名的工作流会让整个 display 验证失败、图整块消失，所以这里必须与 v4 逐字段对齐。
const tcodeWorkflowNamePatternSchema = z
  .object({
    head: z.string().min(1).max(128).optional(),
    tail: z.string().min(1).max(128).optional(),
  })
  .strict();

// 一条边 = runs after；step 边与阶段边同形，`back` 只标循环回边。
const tcodeWorkflowEdgeSchema = z
  .object({
    from: z.string().min(1).max(64),
    to: z.string().min(1).max(64),
    back: z.literal(true).optional(),
  })
  .strict();

const tcodeCreateWorkflowCausalityGraphDisplaySchema = z
  .object({
    steps: z
      .array(
        z
          .object({
            id: z.string().min(1).max(64),
            kind: z.enum(["ask", "world-read"]),
            label: z.string().min(1).max(128),
            // 内联 `agent()` receiver 让 label 落到兜底串时，那个名字的静态形状。
            labelPattern: tcodeWorkflowNamePatternSchema.optional(),
            line: z.number().int().positive().optional(),
            column: z.number().int().positive().optional(),
            lane: z.string().min(1).max(64),
            lanes: z.array(z.string().min(1).max(64)).max(32).optional(),
            // 展开自的站点 id，只出现在 may-set 车道展开的拷贝上（实时叠加的关联键）；
            // 加字段是 additive 的，不带它的旧载荷照常通过 .strict()。
            source: z.string().min(1).max(64).optional(),
            // 作者用 `phase("…")` 标记划入的阶段。
            // 与图的 phases / phaseEdges / exits 同进同退：全在场或全缺席。
            phase: z.string().min(1).max(64).optional(),
            repeat: z.enum(["stack", "serial"]).optional(),
          })
          .strict(),
      )
      .max(64),
    lanes: z
      .array(
        z
          .object({
            id: z.string().min(1).max(64),
            name: z.string().min(1).max(128).optional(),
            // `name` 缺席而 agent() 首参是带洞的模板串时的静态形状；与 name 互斥。
            namePattern: tcodeWorkflowNamePatternSchema.optional(),
            line: z.number().int().positive().optional(),
            column: z.number().int().positive().optional(),
          })
          .strict(),
      )
      .max(32),
    // 参与者与交接；镜像 v4。
    participants: z
      .array(
        z
          .object({
            id: z.string().min(1).max(64),
            phase: z.string().min(1).max(64),
            lane: z.string().min(1).max(64),
            steps: z.array(z.string().min(1).max(64)).min(1).max(64),
            member: z
              .object({ index: z.number().int().nonnegative(), of: z.number().int().positive() })
              .strict()
              .optional(),
            many: z.literal(true).optional(),
          })
          .strict(),
      )
      .max(64),
    handoffs: z
      .array(
        tcodeWorkflowEdgeSchema
          .extend({ types: z.array(z.string().min(1).max(128)).min(1).max(8).optional() })
          .strict(),
      )
      .max(256),
    // 阶段词汇表：作者施加的分组结构，主画面以它为节点。与 phaseEdges / exits / Step.phase
    // 全有或全无——零标记脚本全缺席，UI 据此退回 step/车道视图。零成员阶段也在表里。
    // `unphased` 无 name，显示名由 UI 本地化。
    phases: z
      .array(
        z
          .object({
            id: z.string().min(1).max(64),
            name: z.string().min(1).max(128).optional(),
            line: z.number().int().positive().optional(),
            column: z.number().int().positive().optional(),
            // 进入本阶段时还在跑的其他阶段（它们的 strand 尚未 join），阶段表序，不含自己，
            // 为空时缺席。是节点事实而不是边——控制没有从那里转移过来，所以不进 phaseEdges。
            // 时间轴据此把相邻阶段折成一条分叉的「带」，侧栏迷你轨道画成双线段。
            alongside: z.array(z.string().min(1).max(64)).min(1).max(32).optional(),
          })
          .strict(),
      )
      .max(32)
      .optional(),
    phaseEdges: z.array(tcodeWorkflowEdgeSchema).max(128).optional(),
    // 控制流可在其后正常完成的阶段（阶段视图的「阶段 → 返回物」箭头）；组内可为空数组。
    exits: z.array(z.string().min(1).max(64)).max(32).optional(),
    sink: z.array(z.string().min(1).max(64)).max(64).optional(),
    truncated: z.boolean().optional(),
  })
  .strict();

export const tcodeCreateWorkflowToolResultDisplaySchema = z
  .object({
    kind: z.literal("create_workflow"),
    ok: z.boolean(),
    errorCount: z.number().int().nonnegative(),
    diagnostics: z
      .array(
        z
          .object({
            line: z.number().int().nonnegative(),
            column: z.number().int().nonnegative(),
            code: z.number().int().nonnegative(),
            message: z.string().min(1).max(2_048),
          })
          .strict(),
      )
      .max(100),
    causalityGraph: tcodeCreateWorkflowCausalityGraphDisplaySchema.optional(),
    truncated: z.boolean().optional(),
  })
  .strict();

const tcodeToolResultObjectSchema = jsonObjectSchema.superRefine((result, context) => {
  const display = result.display;
  if (typeof display !== "object" || display === null || Array.isArray(display)) {
    return;
  }
  const kind = (display as Record<string, unknown>).kind;
  const schemaByKind: Record<string, z.ZodTypeAny> = {
    node_repl_images: tcodeNodeReplImageToolResultDisplaySchema,
    create_workflow: tcodeCreateWorkflowToolResultDisplaySchema,
    bash_output: bashOutputDisplaySchema,
  };
  const schema = typeof kind === "string" ? schemaByKind[kind] : undefined;
  if (!schema) return;
  const parsed = schema.safeParse(display);
  if (parsed.success) return;
  for (const issue of parsed.error.issues) {
    context.addIssue({ ...issue, path: ["display", ...issue.path] });
  }
});

export const tcodeProtocolRequestIdSchema = z.union([z.string(), z.number().int()]);
export type TCodeProtocolRequestId = z.infer<typeof tcodeProtocolRequestIdSchema>;

export const tcodeProtocolTraceSchema = z
  .object({
    traceparent: nonEmptyString.optional(),
    traceId: nonEmptyString.optional(),
    parentId: nonEmptyString.optional(),
    spanId: nonEmptyString.optional(),
  })
  .strict();
export type TCodeProtocolTrace = z.infer<typeof tcodeProtocolTraceSchema>;

export const tcodeProtocolRequestSchema = z
  .object({
    id: tcodeProtocolRequestIdSchema,
    method: nonEmptyString,
    params: z.unknown().optional(),
    trace: tcodeProtocolTraceSchema.optional(),
  })
  .strict();
export type TCodeProtocolRequest = z.infer<typeof tcodeProtocolRequestSchema>;

export const tcodeProtocolNotificationSchema = z
  .object({
    method: nonEmptyString,
    params: z.unknown().optional(),
    trace: tcodeProtocolTraceSchema.optional(),
  })
  .strict();
export type TCodeProtocolNotification = z.infer<typeof tcodeProtocolNotificationSchema>;

export const tcodeProtocolResponseSchema = z
  .object({
    id: tcodeProtocolRequestIdSchema,
    result: z.unknown(),
  })
  .strict();
export type TCodeProtocolResponse = z.infer<typeof tcodeProtocolResponseSchema>;

export const tcodeProtocolErrorSchema = z
  .object({
    id: tcodeProtocolRequestIdSchema,
    error: z
      .object({
        code: z.number().int(),
        message: nonEmptyString,
        data: z.unknown().optional(),
      })
      .strict(),
  })
  .strict();
export type TCodeProtocolError = z.infer<typeof tcodeProtocolErrorSchema>;

export const tcodeProtocolMessageSchema = z.union([
  tcodeProtocolRequestSchema,
  tcodeProtocolNotificationSchema,
  tcodeProtocolResponseSchema,
  tcodeProtocolErrorSchema,
]);
export type TCodeProtocolMessage = z.infer<typeof tcodeProtocolMessageSchema>;

export const tcodeProtocolNotifications = {
  pluginStartupDegraded: "startup/pluginsDegraded",
  storageStartup: "startup/storageState",
  providerRuntimeHeadersCancelled: "interaction/providerRuntimeHeadersCancelled",
  mcpTelemetry: "process/mcpTelemetry",
  mcpResourceSamples: "process/mcpResourceSamples",
  toolExecResource: "process/toolExecResource",
  pluginOperationProgress: "plugins/operationProgress",
  processResourceSample: "process/resourceSample",

  processNetworkRequests: "process/networkRequests",
} as const;

export const tcodePluginStartupDegradedSchema = z.object({ reason: z.literal("timeout") }).strict();

/** 启动控制面独立于 task stream；数据库身份不可携带路径/凭据。 */
export const tcodeStorageStartupStateSchema = z
  .object({
    schemaVersion: z.literal(1),
    attemptId: z.string().min(1).max(128),
    sequence: z.number().int().positive(),
    databaseId: z.string().min(1).max(128),
    databaseKind: z.enum(["session", "tasks-index"]),
    phase: z.enum(["checking", "waiting_for_lock", "migrating", "committing", "ready", "failed"]),
    // 包含锁内、版本 SQL 之前的可选 lastAppliedMigrationId；旧通知仍可解析。
    migration: databaseMigrationFactsSchema.optional(),
    elapsedMs: z.number().nonnegative().finite(),
    completed: z.number().int().nonnegative().optional(),
    total: z.number().int().nonnegative().optional(),
    errorCode: databaseStartupErrorCodeSchema.optional(),
    ...databaseStartupErrorDetailsSchema.shape,
  })
  .strict()
  .superRefine((state, context) => {
    if (state.phase === "failed" && !state.errorCode)
      context.addIssue({ code: "custom", message: "failed requires errorCode" });
  });
export type TCodeStorageStartupState = z.infer<typeof tcodeStorageStartupStateSchema>;

const tcodeMcpTelemetryPlatformSchema = z.enum([
  "aix",
  "android",
  "darwin",
  "freebsd",
  "haiku",
  "linux",
  "netbsd",
  "openbsd",
  "sunos",
  "win32",
  "cygwin",
]);
const tcodeMcpTelemetryArchSchema = z.enum([
  "arm",
  "arm64",
  "ia32",
  "loong64",
  "mips",
  "mipsel",
  "ppc",
  "ppc64",
  "riscv64",
  "s390",
  "s390x",
  "x64",
]);
const tcodeMcpTelemetryBaseSchema = z
  .object({
    arch: tcodeMcpTelemetryArchSchema,
    occurredAt: z.number().int().nonnegative(),
    platform: tcodeMcpTelemetryPlatformSchema,
  })
  .strict();
const tcodeMcpProcessTelemetryBaseShape = {
  mcpId: z
    .string()
    .regex(
      /^(?:builtin:(?:[A-Za-z0-9._~-]|%[0-9A-F]{2})+(?::(?:[A-Za-z0-9._~-]|%[0-9A-F]{2})+)*|(?:plugin|custom):[a-f0-9]{12})$/,
    ),
  mcpInstanceId: nonEmptyString,
  mcpIsolation: z.enum(["session", "workspace"]),
  mcpSource: z.enum(["builtin", "plugin", "custom"]),
} as const;

export const tcodeMcpTelemetryEventSchema = z.discriminatedUnion("kind", [
  tcodeMcpTelemetryBaseSchema
    .extend({
      kind: z.literal("process_start"),
      ...tcodeMcpProcessTelemetryBaseShape,
    })
    .strict(),
  tcodeMcpTelemetryBaseSchema
    .extend({
      kind: z.literal("process_crash"),
      ...tcodeMcpProcessTelemetryBaseShape,
      affectedSessionCount: z.number().int().nonnegative().max(10_000),
      exitCode: z.number().int().nullable(),
      signal: nonEmptyString.nullable(),
      uptimeMs: z.number().finite().nonnegative().max(Number.MAX_SAFE_INTEGER),
    })
    .strict(),
  tcodeMcpTelemetryBaseSchema
    .extend({
      kind: z.literal("session_startup"),
      configuredCount: z.number().int().nonnegative().max(10_000),
      connectedCount: z.number().int().nonnegative().max(10_000),
      failedCount: z.number().int().nonnegative().max(10_000),
      processCount: z.number().int().nonnegative().max(10_000),
      sessionId: nonEmptyString,
    })
    .strict(),
  tcodeMcpTelemetryBaseSchema
    .extend({
      kind: z.literal("memory"),
      ...tcodeMcpProcessTelemetryBaseShape,
      memoryKb: z.number().finite().nonnegative().max(Number.MAX_SAFE_INTEGER),
      memoryScope: z.enum(["process_tree", "direct_process"]),
      orphanSuspected: z.boolean(),
      ownerSessionCount: z.number().int().nonnegative().max(10_000),
      unownedSeconds: z.number().finite().nonnegative().max(Number.MAX_SAFE_INTEGER),
    })
    .strict(),
]);
export type TCodeMcpTelemetryEvent = z.infer<typeof tcodeMcpTelemetryEventSchema>;

/** MCP 每五分钟只探测一次，周期由生产者与设备总量过期判据共用。 */
export const TCODE_MCP_RESOURCE_SAMPLE_INTERVAL_MS = 5 * 60_000;

export const tcodeMcpResourceSampleSchema = z
  .object({
    mcpId: tcodeMcpProcessTelemetryBaseShape.mcpId,
    instanceToken: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/),
    sampledAt: z.number().int().nonnegative(),
    intervalMs: z.number().finite().positive(),
    processCount: z.number().int().positive().max(100_000),
    rssKbTotal: z.number().finite().nonnegative().max(Number.MAX_SAFE_INTEGER),
    rssKbMaxProcess: z.number().finite().nonnegative().max(Number.MAX_SAFE_INTEGER),
    cpuTimeMsDelta: z.number().finite().nonnegative().max(Number.MAX_SAFE_INTEGER),
    uptimeMinutes: z.number().int().nonnegative(),
    platform: tcodeMcpTelemetryPlatformSchema,
    arch: tcodeMcpTelemetryArchSchema,
    logicalCpuCount: z.number().int().positive().max(4_096),
    totalMemoryGb: z.number().int().nonnegative().max(1_048_576),
  })
  .strict();
export type TCodeMcpResourceSample = z.infer<typeof tcodeMcpResourceSampleSchema>;
// 通知输入有界；main 另按每个上报窗口的 32 个 MCP 分组执行事件额度。
export const tcodeMcpResourceSamplesSchema = z.array(tcodeMcpResourceSampleSchema).max(1_024);

export const BASH_RESOURCE_SAMPLE_INTERVAL_MS = 15_000;
export const BASH_RESOURCE_MAX_SAMPLES = 20;

/** Bash 子进程的有界完成事实；禁止命令、路径与会话标识进入遥测旁路。 */
export const tcodeToolExecResourceSchema = z
  .object({
    // 同一完成事实可能经多个 Host 转发；随机标识仅供 main 去重，旧 CLI 缺字段仍兼容。
    completionToken: z.string().uuid().optional(),
    platform: tcodeMcpTelemetryPlatformSchema,
    toolName: z.literal("bash"),
    durationMs: z.number().finite().min(BASH_RESOURCE_SAMPLE_INTERVAL_MS),
    exitKind: z.enum(["completed", "timeout", "killed", "error"]),
    treeRssKbPeak: z.number().finite().nonnegative().optional(),
    treeCpuTimeMs: z.number().finite().nonnegative().optional(),
    sampleCount: z.number().int().nonnegative().max(BASH_RESOURCE_MAX_SAMPLES),
    cliRssKb: z.number().finite().nonnegative(),
    systemFreeMemoryKb: z.number().finite().nonnegative(),
  })
  .strict();
export type TCodeToolExecResource = z.infer<typeof tcodeToolExecResourceSchema>;

export const tcodeProcessResourceSampleSchema = z
  .object({
    platform: z.enum([
      "aix",
      "android",
      "darwin",
      "freebsd",
      "haiku",
      "linux",
      "netbsd",
      "openbsd",
      "sunos",
      "win32",
      "cygwin",
    ]),
    arch: z.enum([
      "arm",
      "arm64",
      "ia32",
      "loong64",
      "mips",
      "mipsel",
      "ppc",
      "ppc64",
      "riscv64",
      "s390",
      "s390x",
      "x64",
    ]),
    logicalCpuCount: z.number().int().positive().max(4_096),
    intervalMs: z
      .number()
      .int()
      .positive()
      .max(7 * 24 * 60 * 60 * 1_000),
    cpuCores: z.number().finite().nonnegative().max(4_096),
    cpuPercent: z.number().finite().nonnegative().max(100_000),
    rssKb: z.number().finite().nonnegative().max(Number.MAX_SAFE_INTEGER),
    /**
     * 以下四项为遥测新增字段，全部可选：旧 CLI 发来的样本仍能通过校验，因此
     * **不递增协议握手版本号**（握手版本是兼容性开关，不是字段版本）。
     */
    heapUsedKb: z.number().finite().nonnegative().max(Number.MAX_SAFE_INTEGER).optional(),
    uptimeMinutes: z
      .number()
      .int()
      .nonnegative()
      .max(10 * 365 * 24 * 60)
      .optional(),
    totalMemoryGb: z.number().int().nonnegative().max(1_048_576).optional(),
    /**
     * CLI 进程启动时随机生成的实例标识，仅供 app 侧 main 统计「同时存活几个 CLI 进程」
     * 与「最大单进程 RSS」。不进 ARMS 属性、不含 pid。收紧字符集是隐私红线的机械保障：
     * 路径、workspace 标识这类内容不可能通过校验。
     */
    instanceToken: z
      .string()
      .regex(/^[A-Za-z0-9_-]{8,64}$/)
      .optional(),
  })
  .strict();
export type TCodeProcessResourceSample = z.infer<typeof tcodeProcessResourceSampleSchema>;

export const tcodeProcessChildProcessesParamsSchema = z.object({}).strict();
export const tcodeProcessChildProcessSchema = z
  .object({
    pid: z.number().int().positive(),
    serverName: nonEmptyString,
    mcpSource: z.enum(["builtin", "plugin", "custom"]),
    /** 官方/第三方插件的插件名（`plugin:<name>:<key>` 的 name，或官方 host MCP 对应插件）；custom 无 */
    pluginName: nonEmptyString.optional(),
    /**
     * 当前持有该进程的会话标识。空数组表示已知没有会话持有；缺省表示 CLI 版本较旧、无法回报，
     * 界面不能把缺省当作"无会话"。
     */
    sessionIds: z.array(nonEmptyString).max(256).optional(),
  })
  .strict();
export const tcodeProcessChildProcessesResultSchema = z
  .object({
    processes: z.array(tcodeProcessChildProcessSchema).max(10_000),
  })
  .strict();
export type TCodeProcessChildProcess = z.infer<typeof tcodeProcessChildProcessSchema>;
export type TCodeProcessChildProcessesResult = z.infer<
  typeof tcodeProcessChildProcessesResultSchema
>;

export const tcodeMcpRuntimeMaintenanceParamsSchema = z.object({ paused: z.boolean() }).strict();
export const tcodeMcpRuntimeMaintenanceResultSchema = z
  .object({ closedConnections: z.number().int().nonnegative() })
  .strict();

export type TCodeDeliveryKind = z.infer<typeof tcodeDeliveryKindSchema>;
// TurnStarted 与持久 message 必须共用同一来源词表；否则 live event 能通过而 cold
// message 在 app/agent 边界被拒绝，造成 continuous/replayable 语义分叉。
const tcodeTurnInputSourceSchema = legacyZcodeSyntheticUserMessageSourceSchema;
export const tcodeSessionPersistenceSchema = z.enum(["immediate", "deferred"]);
export type TCodeSessionPersistence = z.infer<typeof tcodeSessionPersistenceSchema>;
export type TCodeWorkspaceRef = z.infer<typeof tcodeWorkspaceRefSchema>;
export const tcodePermissionOptionSchema = z
  .object({
    optionId: nonEmptyString,
    kind: nonEmptyString,
    name: nonEmptyString,
    description: z.string().optional(),
    response: tcodePermissionResponseSchema,
  })
  .strict();

const tcodeProtocolMcpEntrySchema = z
  .object({
    name: nonEmptyString,
    value: z.string(),
  })
  .strict();

const tcodeProtocolMcpOAuthSchema = z.union([
  z
    .object({
      type: z.literal("client_credentials"),
      clientId: nonEmptyString,
      clientSecret: nonEmptyString,
      clientName: nonEmptyString.optional(),
      scope: z.string().optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal("authorization_code"),
      clientId: nonEmptyString.optional(),
      clientSecret: nonEmptyString.optional(),
      clientName: nonEmptyString.optional(),
      redirectPath: nonEmptyString.optional(),
      scope: z.string().optional(),
    })
    .strict(),
]);

export const tcodeProtocolMcpServerSchema = z.union([
  z
    .object({
      name: nonEmptyString,
      command: nonEmptyString,
      scope: z.enum(["user", "workspace"]).optional(),
      cwd: nonEmptyString.optional(),
      alwaysLoad: z.boolean().optional(),
      args: z.array(z.string()),
      env: z.array(tcodeProtocolMcpEntrySchema),
      isolation: z.enum(["session", "workspace"]).optional(),
      protocolVersion: z.enum(["legacy", "auto", "2026-07-28"]).optional(),
      timeoutMs: z.number().int().positive().optional(),
    })
    .strict(),
  z
    .object({
      name: nonEmptyString,
      type: z.enum(["http", "sse"]),
      scope: z.enum(["user", "workspace"]).optional(),
      alwaysLoad: z.boolean().optional(),
      url: nonEmptyString,
      headers: z.array(tcodeProtocolMcpEntrySchema),
      oauth: tcodeProtocolMcpOAuthSchema.optional(),
      isolation: z.enum(["session", "workspace"]).optional(),
      protocolVersion: z.enum(["legacy", "auto", "2026-07-28"]).optional(),
      timeoutMs: z.number().int().positive().optional(),
    })
    .strict(),
]);
export type TCodeProtocolMcpServer = z.infer<typeof tcodeProtocolMcpServerSchema>;

export const tcodeMcpServerStatusKindSchema = z.enum([
  "connecting",
  "connected",
  "disabled",
  "disconnected",
  "failed",
  "untrusted",
]);
export const MCP_SERVER_FAILURE_KINDS = [
  "config_invalid",
  "runtime_unavailable",
  "process_start_failed",
  "network_unreachable",
  "connection_timeout",
  "protocol_negotiation_failed",
  "tool_list_failed",
  "unexpected_disconnect",
  "oauth_authorization_failed",
  // HTTP、SSE 服务器返回 401、403：区别于网络不可达，提示用户检查请求头里的令牌与权限。
  "authentication_required",
  "access_denied",
  "official_origin_untrusted",
  "not_authenticated",
  "coding_plan_required",
  "server_not_found",
  "server_unavailable",
  "rate_limited",
  "server_internal_error",
  "protocol_error",
  "status_unavailable",
  "connection_failed",
] as const;
export const mcpServerFailureKindSchema = z.enum(MCP_SERVER_FAILURE_KINDS);
export type McpServerFailureKind = z.infer<typeof mcpServerFailureKindSchema>;
export const workspaceMcpTrustReviewSchema = z
  .object({
    declarationDigest: z.string().regex(/^[a-f0-9]{64}$/u),
    sourcePaths: z.array(nonEmptyString),
    display: z.string(),
    trusted: z.boolean(),
    configuredEnabled: z.boolean(),
    transport: z.enum(["stdio", "http", "sse"]),
  })
  .strict();
export type WorkspaceMcpTrustReview = z.infer<typeof workspaceMcpTrustReviewSchema>;
export const tcodeWorkspaceMcpTrustParamsSchema = z
  .object({
    workspace: tcodeWorkspaceRefSchema,
    serverName: nonEmptyString,
    declarationDigest: z.string().regex(/^[a-f0-9]{64}$/u),
    trusted: z.boolean(),
  })
  .strict();
export const tcodeWorkspaceMcpTrustResultSchema = z
  .object({
    accepted: z.boolean(),
    reasonCode: z
      .enum(["workspace_mcp_declaration_changed", "workspace_mcp_trust_unavailable"])
      .optional(),
  })
  .strict();
export type TCodeWorkspaceMcpTrustResult = z.infer<typeof tcodeWorkspaceMcpTrustResultSchema>;
export const tcodeMcpServerStatusSnapshotSchema = z
  .object({
    status: tcodeMcpServerStatusKindSchema,
    workspaceTrust: workspaceMcpTrustReviewSchema.optional(),
    transport: z.enum(["stdio", "http", "sse"]),
    toolCount: z.number().int().nonnegative(),
    /** 暴露给模型的工具定义的估算 token 数；缺省表示尚未测得（未连接、旧版 CLI），不是 0。 */
    toolDefinitionTokens: z.number().int().nonnegative().optional(),
    updatedAt: nonEmptyString,
    error: z.string().optional(),
    failureKind: mcpServerFailureKindSchema.optional(),
    serverRequestId: nonEmptyString.optional(),
    protocolEra: z.enum(["legacy", "modern"]).optional(),
    authorization: z
      .object({
        type: z.literal("oauth_authorization_code"),
        authorizationUrl: nonEmptyString,
        startedAt: nonEmptyString,
      })
      .strict()
      .optional(),
  })
  .strict();
export type TCodeMcpServerStatusSnapshot = z.infer<typeof tcodeMcpServerStatusSnapshotSchema>;

export const tcodeMcpListModeSchema = z.enum(["connect", "status"]);
export type TCodeMcpListMode = z.infer<typeof tcodeMcpListModeSchema>;

export const tcodeMcpListParamsSchema = z
  .object({
    workspace: tcodeWorkspaceRefSchema,
    mcpServers: z.array(tcodeProtocolMcpServerSchema).optional(),
    mode: tcodeMcpListModeSchema.default("connect"),
  })
  .strict();
export const tcodeMcpListResultSchema = z
  .object({
    statuses: z.record(z.string(), tcodeMcpServerStatusSnapshotSchema),
  })
  .strict();
export type TCodeMcpListResult = z.infer<typeof tcodeMcpListResultSchema>;

// 插件 UI：UI 发起的 MCP 资源读取与工具调用，
// 按 pluginId 限定 server 归属，agent 侧 fail closed。
export const tcodeMcpUiOpenInstanceParamsSchema = z
  .object({
    accountContext: z.string().max(256).optional(),
    workspace: tcodeWorkspaceRefSchema,
    sessionId: nonEmptyString,
    pluginId: nonEmptyString,
    serverName: nonEmptyString,
    scopeId: nonEmptyString.max(4096),
    resourceUri: nonEmptyString.max(2048),
    ownerWebContentsId: z.number().int().positive(),
  })
  .strict();

export const tcodeMcpUiOpenInstanceResultSchema = mcpAppInstanceSchema;

export type TCodeMcpUiOpenInstanceParams = z.infer<typeof tcodeMcpUiOpenInstanceParamsSchema>;

const tcodeMcpUiPluginScopeShape = {
  instance: mcpAppInstanceSchema,

  workspace: tcodeWorkspaceRefSchema,
  sessionId: nonEmptyString,
  pluginId: nonEmptyString,
  serverName: nonEmptyString,
};

export const tcodeMcpUiCloseInstanceParamsSchema = z
  .object({ ...tcodeMcpUiPluginScopeShape, onlyIfIdle: z.boolean().optional() })
  .strict();

export const tcodeMcpUiCloseInstanceResultSchema = z.object({ closed: z.boolean() }).strict();

export const tcodeMcpReadResourceParamsSchema = z
  .object({ ...tcodeMcpUiPluginScopeShape, uri: nonEmptyString.max(2048) })
  .strict();

export type TCodeMcpReadResourceParams = z.infer<typeof tcodeMcpReadResourceParamsSchema>;

export const tcodeMcpResourceContentSchema = z
  .object({
    uri: z.string(),
    mimeType: z.string().optional(),
    text: z.string().optional(),
    blob: z.string().optional(),
    _meta: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();

export const tcodeMcpReadResourceResultSchema = z
  .object({ contents: z.array(tcodeMcpResourceContentSchema) })
  .strict();

export type TCodeMcpReadResourceResult = z.infer<typeof tcodeMcpReadResourceResultSchema>;

/**
 * 插件页面发起的 `resources/read` 代理。
 * 与 `mcp/readResource`（宿主取 ui:// HTML）参数同形，但结果去掉 `_meta`、受 8 MiB 与 mimeType 白名单约束。
 */
export const tcodeMcpUiReadResourceParamsSchema = tcodeMcpReadResourceParamsSchema;

export type TCodeMcpUiReadResourceParams = z.infer<typeof tcodeMcpUiReadResourceParamsSchema>;

export const tcodeMcpUiResourceContentSchema = z
  .object({
    uri: z.string(),
    mimeType: z.string().optional(),
    text: z.string().optional(),
    blob: z.string().optional(),
  })
  .strict();

export const tcodeMcpUiReadResourceResultSchema = z
  .object({ contents: z.array(tcodeMcpUiResourceContentSchema) })
  .strict();

export type TCodeMcpUiReadResourceResult = z.infer<typeof tcodeMcpUiReadResourceResultSchema>;

export const tcodeMcpUiSamplingParamsSchema = z
  .object({
    ...tcodeMcpUiPluginScopeShape,
    operationId: nonEmptyString.max(128),
    request: mcpAppsSamplingParamsSchema,
  })
  .strict();

export const tcodeMcpUiCancelSamplingParamsSchema = z
  .object({ ...tcodeMcpUiPluginScopeShape, operationId: nonEmptyString.max(128) })
  .strict();

export const tcodeMcpUiSamplingResultSchema = mcpAppsSamplingResultSchema;

export type TCodeMcpUiSamplingParams = z.infer<typeof tcodeMcpUiSamplingParamsSchema>;

export type TCodeMcpUiCancelSamplingParams = z.infer<typeof tcodeMcpUiCancelSamplingParamsSchema>;

export const tcodeMcpUiCallToolParamsSchema = z
  .object({
    ...tcodeMcpUiPluginScopeShape,
    toolName: nonEmptyString,
    arguments: z.record(z.string(), z.unknown()).optional(),
    /** 宿主生成的调用 id，配合 `mcp/uiCancelCall` 取消进行中的调用。 */
    callId: nonEmptyString.max(128),
  })
  .strict();

export type TCodeMcpUiCallToolParams = z.infer<typeof tcodeMcpUiCallToolParamsSchema>;

/** 取消页面发起的工具调用（卡片卸载、会话切换）；agent 侧 abort 到 MCP client。 */
export const tcodeMcpUiCancelCallParamsSchema = z
  .object({ ...tcodeMcpUiPluginScopeShape, callId: nonEmptyString.max(128) })
  .strict();

export type TCodeMcpUiCancelCallParams = z.infer<typeof tcodeMcpUiCancelCallParamsSchema>;

export const tcodeMcpUiCancelCallResultSchema = z.object({ cancelled: z.boolean() }).strict();

export type TCodeMcpUiCancelCallResult = z.infer<typeof tcodeMcpUiCancelCallResultSchema>;

/** 页面发起的 resources/list、resources/templates/list、subscribe、unsubscribe 代理。 */
export const tcodeMcpUiListResourcesParamsSchema = z
  .object({ ...tcodeMcpUiPluginScopeShape, cursor: nonEmptyString.max(2048).optional() })
  .strict();

export type TCodeMcpUiListResourcesParams = z.infer<typeof tcodeMcpUiListResourcesParamsSchema>;

const tcodeMcpUiResourceDescriptorSchema = z
  .object({
    uri: z.string(),
    name: z.string().optional(),
    title: z.string().optional(),
    description: z.string().optional(),
    mimeType: z.string().optional(),
    // MCP Resource 的标准字段；规范把资源级 csp / prefersBorder 放在这里，宿主读 HTML 项缺 _meta 时回退用。
    _meta: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();

export const tcodeMcpUiListResourcesResultSchema = z
  .object({
    resources: z.array(tcodeMcpUiResourceDescriptorSchema),
    nextCursor: z.string().optional(),
  })
  .strict();

export type TCodeMcpUiListResourcesResult = z.infer<typeof tcodeMcpUiListResourcesResultSchema>;

export const tcodeMcpUiListResourceTemplatesResultSchema = z
  .object({
    resourceTemplates: z.array(
      z
        .object({
          uriTemplate: z.string(),
          name: z.string().optional(),
          title: z.string().optional(),
          description: z.string().optional(),
          mimeType: z.string().optional(),
        })
        .strict(),
    ),
    nextCursor: z.string().optional(),
  })
  .strict();

export type TCodeMcpUiListResourceTemplatesResult = z.infer<
  typeof tcodeMcpUiListResourceTemplatesResultSchema
>;

/** 订阅者身份 = 会话 + 沙箱作用域 + 实例代际（initId）；dispose 只退订本代际，新实例不受影响。 */
export const tcodeMcpUiResourceSubscriptionParamsSchema = z
  .object({
    ...tcodeMcpUiPluginScopeShape,
    scopeId: nonEmptyString.max(256),
    generation: z.number().int().nonnegative(),
    uri: nonEmptyString.max(2048),
  })
  .strict();

export type TCodeMcpUiResourceSubscriptionParams = z.infer<
  typeof tcodeMcpUiResourceSubscriptionParamsSchema
>;

export const tcodeMcpUiResourceSubscriptionResultSchema = z.object({}).strict();

/**
 * App-Provided Tools：实例身份 = 会话 + 沙箱作用域 + 代际（与资源订阅同一三元组）。
 * 登记按实例整体替换；调用认领 / 回传按 callId 幂等。
 */
const tcodeMcpUiAppToolInstanceShape = {
  ...tcodeMcpUiPluginScopeShape,
  scopeId: nonEmptyString.max(256),
  generation: z.number().int().nonnegative(),
};

export const tcodeMcpUiRegisterAppToolsParamsSchema = z
  .object({
    ...tcodeMcpUiAppToolInstanceShape,
    tools: z.array(mcpAppsAppToolDescriptorSchema).max(MCP_APPS_APP_TOOLS_MAX_PER_INSTANCE),
  })
  .strict();

export type TCodeMcpUiRegisterAppToolsParams = z.infer<
  typeof tcodeMcpUiRegisterAppToolsParamsSchema
>;

export const tcodeMcpUiRegisterAppToolsResultSchema = z
  .object({ tools: z.array(z.object({ name: z.string(), modelName: z.string() }).strict()) })
  .strict();

export type TCodeMcpUiRegisterAppToolsResult = z.infer<
  typeof tcodeMcpUiRegisterAppToolsResultSchema
>;

export const tcodeMcpUiUnregisterAppToolsParamsSchema = z
  .object(tcodeMcpUiAppToolInstanceShape)
  .strict();

export type TCodeMcpUiUnregisterAppToolsParams = z.infer<
  typeof tcodeMcpUiUnregisterAppToolsParamsSchema
>;

export const tcodeMcpUiUnregisterAppToolsResultSchema = z
  .object({ removed: z.number().int().nonnegative() })
  .strict();

export type TCodeMcpUiUnregisterAppToolsResult = z.infer<
  typeof tcodeMcpUiUnregisterAppToolsResultSchema
>;

export const tcodeMcpUiClaimAppToolCallParamsSchema = z
  .object({
    ...tcodeMcpUiAppToolInstanceShape,
    callId: nonEmptyString.max(MCP_APPS_APP_TOOL_CALL_ID_MAX_CHARS),
  })
  .strict();

export type TCodeMcpUiClaimAppToolCallParams = z.infer<
  typeof tcodeMcpUiClaimAppToolCallParamsSchema
>;

export const tcodeMcpUiAppToolAcceptedResultSchema = z.object({ accepted: z.boolean() }).strict();

export type TCodeMcpUiAppToolAcceptedResult = z.infer<typeof tcodeMcpUiAppToolAcceptedResultSchema>;

export const tcodeMcpUiResolveAppToolCallParamsSchema = z
  .object({
    ...tcodeMcpUiAppToolInstanceShape,
    callId: nonEmptyString.max(MCP_APPS_APP_TOOL_CALL_ID_MAX_CHARS),
    result: mcpAppsAppToolCallResultSchema.optional(),
    error: z
      .object({ message: z.string().max(MCP_APPS_APP_TOOL_ERROR_MESSAGE_MAX_CHARS) })
      .strict()
      .optional(),
  })
  .strict()
  .refine((value) => (value.result === undefined) !== (value.error === undefined), {
    message: "exactly one of result or error is required",
  });

export type TCodeMcpUiResolveAppToolCallParams = z.infer<
  typeof tcodeMcpUiResolveAppToolCallParamsSchema
>;

export const tcodeMcpUiCallToolResultSchema = z
  .object({
    content: z.array(z.record(z.string(), z.unknown())),
    structuredContent: z.unknown().optional(),
    isError: z.boolean().optional(),
    _meta: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();

export type TCodeMcpUiCallToolResult = z.infer<typeof tcodeMcpUiCallToolResultSchema>;

export const tcodeSessionImportMessageSchema = z
  .object({
    role: z.enum(["user", "assistant"]),
    content: z.string(),
    timestamp: timestampMsSchema.optional(),
  })
  .strict();
export type TCodeSessionImportMessage = z.infer<typeof tcodeSessionImportMessageSchema>;

export const tcodeSessionImportHistorySchema = z.discriminatedUnion("source", [
  z
    .object({
      source: z.literal("claudeCode"),
      title: z.string().optional(),
      createdAt: timestampMsSchema.optional(),
      updatedAt: timestampMsSchema.optional(),
      messages: z.array(tcodeSessionImportMessageSchema).min(1),
    })
    .strict(),
  z
    .object({
      source: z.literal("sharedContext"),
      title: z.string().trim().min(1),
      createdAt: timestampMsSchema.optional(),
      markdown: z.string().min(1),
      provenance: z
        .object({
          shareId: z.string().trim().min(1),
          contextId: z.string().trim().min(1).optional(),
          shareUrl: z.string().url().optional(),
          status: z.enum(["pending", "reserved", "attached", "discarded"]).optional(),
          projectionSha256: z.string().regex(/^[0-9a-f]{64}$/u),
          artifactSetSha256: z.string().regex(/^[0-9a-f]{64}$/u),
          formatterVersion: z.literal(1),
          markdownSha256: z.string().regex(/^[0-9a-f]{64}$/u),
          installedArtifacts: z.array(
            z
              .object({
                artifactId: z.string().trim().min(1),
                workspaceRelativePath: z.string().trim().min(1),
              })
              .strict(),
          ),
        })
        .strict(),
    })
    .strict(),
]);
export type TCodeSessionImportHistory = z.infer<typeof tcodeSessionImportHistorySchema>;

export const tcodeThoughtLevelOptionSchema = z
  .object({
    value: nonEmptyString,
    label: nonEmptyString,
    description: z.string().optional(),
  })
  .strict();
export const tcodeModelReasoningOptionsSchema = z
  .object({
    levels: z.array(tcodeThoughtLevelOptionSchema),
    defaultLevel: nonEmptyString.optional(),
  })
  .strict();
export type TCodeModelReasoningOptions = z.infer<typeof tcodeModelReasoningOptionsSchema>;

export const tcodeModelFormatPropertiesSchema = completeModelPropertiesDataSchema.pick({
  inputFormat: true,
  outputFormat: true,
});
export type TCodeModelFormatProperties = z.infer<typeof tcodeModelFormatPropertiesSchema>;

export const tcodeModelOptionSchema = z
  .object({
    ref: modelSelectionSchema,
    label: nonEmptyString,
    providerLabel: nonEmptyString.optional(),
    description: z.string().optional(),
    contextWindow: z.number().int().positive().optional(),
    maxOutputTokens: z.number().int().positive().optional(),
    reasoning: tcodeModelReasoningOptionsSchema.optional(),
    properties: tcodeModelFormatPropertiesSchema,
    disabledReason: z.string().optional(),
  })
  .strict();
export type TCodeModelOption = z.infer<typeof tcodeModelOptionSchema>;

export const tcodeAccountAccessSchema = z.discriminatedUnion("planKind", [
  z
    .object({
      type: z.literal("zhipu-account"),
      family: z.enum(["zai", "bigmodel"]),
      planKind: z.literal("start-plan"),
    })
    .strict(),
  z
    .object({
      type: z.literal("zhipu-account"),
      family: z.enum(["zai", "bigmodel"]),
      planKind: z.literal("individual-coding-plan"),
    })
    .strict(),
  z
    .object({
      type: z.literal("zhipu-account"),
      family: z.enum(["zai", "bigmodel"]),
      planKind: z.literal("team-coding-plan"),
      productId: nonEmptyString,
      organizationId: nonEmptyString,
      projectId: nonEmptyString,
    })
    .strict(),
]);
export type TCodeAccountAccess = z.infer<typeof tcodeAccountAccessSchema>;

/** Active Model 固定的账号访问类别；当前商品和 Team scope 由账号服务在请求期解析。 */
export const tcodeProviderAccountAccessSchema = z
  .object({
    type: z.literal("zhipu-account"),
    accountType: z.enum(["zai", "bigmodel"]),
    mode: z.enum(["start-plan", "individual-coding-plan", "team-coding-plan", "off-peak"]),
    entitled: z.boolean(),
  })
  .strict();
export type TCodeProviderAccountAccess = z.infer<typeof tcodeProviderAccountAccessSchema>;

export type TCodeSessionMode = z.infer<typeof tcodeSessionModeSchema>;
export type TCodeSessionKind = z.infer<typeof tcodeSessionKindSchema>;
export type TCodeSessionGoal = z.infer<typeof tcodeSessionGoalSchema>;

export const tcodeSessionTodoItemSchema = z
  .object({
    content: nonEmptyString,
    status: z.enum(["pending", "in_progress", "completed"]),
    priority: z.enum(["high", "medium", "low"]),
  })
  .strict();
export const tcodeSessionGoalStatsSchema = z
  .object({
    timeUsedSeconds: z.number().int().nonnegative(),
    tokensUsed: z.number().int().nonnegative(),
    tokenBudget: z.number().int().positive().nullable(),
    contextUsed: z.number().int().nonnegative(),
    contextWindow: z.number().int().nonnegative(),
    toolCallCount: z.number().int().nonnegative(),
    iterationCount: z.number().int().nonnegative(),
  })
  .strict();
export type TCodeSessionGoalStats = z.infer<typeof tcodeSessionGoalStatsSchema>;
export type TCodeSessionGoalVerification = z.infer<typeof tcodeSessionGoalVerificationSchema>;
export type TCodeSessionGoalVerificationTimeline = z.infer<
  typeof tcodeSessionGoalVerificationTimelineSchema
>;

export const tcodeSessionTodoGroupSchema = z
  .object({
    id: nonEmptyString,
    source: z.enum(["goal_iteration", "session"]),
    goalIteration: z.number().int().positive().optional(),
    targetId: nonEmptyString.optional(),
    startedAt: timestampMsSchema.optional(),
    updatedAt: timestampMsSchema.optional(),
    todos: z.array(tcodeSessionTodoItemSchema),
  })
  .strict();
export type TCodeSessionTodoGroup = z.infer<typeof tcodeSessionTodoGroupSchema>;

export const tcodeSessionSettingsStateSchema = z
  .object({
    model: z
      .object({
        // 未绑定是合法恢复状态；不能为满足协议而伪造模型或阻断历史读取。
        current: modelSelectionSchema.optional(),
        available: z.array(tcodeModelOptionSchema),
        lastUsed: modelSelectionSchema.optional(),
      })
      .strict(),
    thoughtLevel: z
      .object({
        enabled: z.boolean(),
        current: nonEmptyString.optional(),
        defaultLevel: nonEmptyString.optional(),
        available: z.array(tcodeThoughtLevelOptionSchema),
      })
      .strict(),
    mode: z
      .object({
        current: tcodeSessionModeSchema,
      })
      .strict(),
    permission: z
      .object({
        mode: tcodeSessionModeSchema.optional(),
        rulesRevision: z.number().int().nonnegative().optional(),
      })
      .strict()
      .optional(),
  })
  .strict();
export type TCodeSessionSettingsState = z.infer<typeof tcodeSessionSettingsStateSchema>;
export const tcodePendingPermissionSchema = z
  .object({
    requestId: nonEmptyString,
    toolCallId: nonEmptyString,
    toolName: nonEmptyString,
    reason: z.string(),
    riskLevel: z.enum(["low", "medium", "high", "critical"]),
    input: z.unknown().optional(),
    origin: tcodeInteractionRequestOriginSchema.optional(),
    options: z.array(tcodePermissionOptionSchema).min(1),
    requestedAt: timestampMsSchema,
  })
  .strict();
export type TCodePendingPermission = z.infer<typeof tcodePendingPermissionSchema>;

export const tcodeActiveToolCallSchema = z
  .object({
    toolCallId: nonEmptyString,
    toolName: nonEmptyString,
    status: z.enum(["pending", "running", "completed", "failed", "denied"]),
    startedAt: timestampMsSchema.optional(),
  })
  .strict();
export type TCodeActiveToolCall = z.infer<typeof tcodeActiveToolCallSchema>;

export const tcodeSessionProjectionSchema = z
  .object({
    sessionId: nonEmptyString,
    status: tcodeSessionStatusSchema,
    mode: tcodeSessionModeSchema,
    turnCount: z.number().int().nonnegative(),
    totalTokenCount: z.number().int().nonnegative(),
    contextUsed: z.number().int().nonnegative(),
    contextWindow: z.number().int().nonnegative(),
    currentTurnId: nonEmptyString.optional(),
    pendingPermissions: z.array(tcodePendingPermissionSchema),
    activeToolCalls: z.array(tcodeActiveToolCallSchema),
    backgroundJobs: z.array(jsonObjectSchema),
    target: tcodeSessionGoalSchema.nullable().optional(),
    lastError: z
      .object({
        type: nonEmptyString,
        code: nonEmptyString.optional(),
        message: nonEmptyString,
        detail: z.string().optional(),
        attribution: errorAttributionSchema.optional(),
      })
      .strict()
      .optional(),
  })
  .strict();
export type TCodeSessionProjection = z.infer<typeof tcodeSessionProjectionSchema>;
export type TCodeToolState = z.infer<typeof tcodeToolStateSchema>;
export const tcodeSlashCommandSchema = z
  .object({
    name: nonEmptyString,
    description: z.string(),
    inputHint: z.string().optional(),
    source: z.enum(["builtin", "custom"]).optional(),
  })
  .strict();
export type TCodeSessionApiRetryStatus = z.infer<typeof tcodeSessionApiRetryStatusSchema>;
export type TCodeSessionContextUsage = z.infer<typeof tcodeSessionContextUsageSchema>;
export const tcodeModelStreamingKindSchema = z.enum([
  "start",
  "finish",
  "error",
  "text_start",
  "text_delta",
  "text_end",
  "reasoning_start",
  "reasoning_delta",
  "reasoning_end",
  "tool_input_start",
  "tool_input_delta",
  "tool_input_end",
  "tool_call",
]);
export const tcodeModelStreamingEventPayloadSchema = z
  .object({
    assistantMessageId: z.string().optional(),
    delta: z.string().optional(),
    done: z.boolean().optional(),
    input: z.unknown().optional(),
    kind: tcodeModelStreamingKindSchema,
    partId: z.string().optional(),
    providerExecuted: z.boolean().optional(),
    toolCallId: z.string().optional(),
    toolName: z.string().optional(),
  })
  .strict();
export const tcodeSessionStateSnapshotSchema = z
  .object({
    protocol: z
      .object({
        name: z.literal(TCODE_PROTOCOL_NAME),
        version: z.literal(TCODE_PROTOCOL_VERSION),
      })
      .strict(),
    session: tcodeSessionInfoSchema,
    settings: tcodeSessionSettingsStateSchema,
    projection: tcodeSessionProjectionSchema,
    runtime: tcodeSessionRuntimeStateSchema,
    messages: z.array(tcodeMessageWithPartsSchema),
    goalStats: tcodeSessionGoalStatsSchema.optional(),
    todos: z.array(tcodeSessionTodoItemSchema).optional(),
    todoGroups: z.array(tcodeSessionTodoGroupSchema).optional(),
    slashCommands: z.array(tcodeSlashCommandSchema).optional(),
  })
  .strict();
export type TCodeSessionStateSnapshot = z.infer<typeof tcodeSessionStateSnapshotSchema>;

export const tcodeEventEnvelopeSchema = z
  .object({
    eventId: nonEmptyString,
    sessionId: nonEmptyString,
    turnId: nonEmptyString.optional(),
    seq: z.number().int().nonnegative(),
    traceId: nonEmptyString.optional(),
    timestamp: timestampMsSchema,
    deliveryKind: tcodeDeliveryKindSchema.optional(),
  })
  .strict();

const tcodeComputerUseOperationEventBaseSchema = z
  .object({
    runtimeIncarnationId: nonEmptyString.optional(),
    creationOrdinal: z.number().int().positive().optional(),
    eventId: nonEmptyString,
    sequenceNumber: z.number().int().nonnegative(),
    sessionId: nonEmptyString,
    timestamp: timestampMsSchema,
  })
  .strict();

const tcodeComputerUseTurnStartedEventSchema = tcodeComputerUseOperationEventBaseSchema.extend({
  kind: z.literal("turn-started"),
  turnId: nonEmptyString,
});
const tcodeComputerUseTurnCompletedEventSchema = tcodeComputerUseOperationEventBaseSchema.extend({
  kind: z.literal("turn-completed"),
  turnId: nonEmptyString,
  terminationReason: z.enum(["completed", "cancelled"]).optional(),
});
const tcodeComputerUseTurnFailedEventSchema = tcodeComputerUseOperationEventBaseSchema.extend({
  kind: z.literal("turn-failed"),
  turnId: nonEmptyString,
});
const tcodeComputerUseToolScheduledEventSchema = tcodeComputerUseOperationEventBaseSchema.extend({
  kind: z.literal("tool-scheduled"),
  turnId: nonEmptyString,
  toolCallId: nonEmptyString,
  toolName: nonEmptyString,
  // 这个 cell 是否在用 Computer Use。只表达布尔事实，不再携带动作名——旧的
  // operationAction 靠从模型源码里抽取动作名得到，SDK 面一变就整体失配（见
  // bootstrap/src/tcode-protocol/computer-use-operation-event.ts 的 usesComputerUse）。
  // 只挂在 scheduled 上：ToolCallStartedPayload 没有 input，start 时已拿不到模型源码。
  computerUse: z.literal(true).optional(),
});
const tcodeComputerUseToolStartedEventSchema = tcodeComputerUseOperationEventBaseSchema.extend({
  kind: z.literal("tool-started"),
  turnId: nonEmptyString.optional(),
  toolCallId: nonEmptyString,
  toolName: nonEmptyString.optional(),
});
const tcodeComputerUseSessionClosedEventSchema = tcodeComputerUseOperationEventBaseSchema.extend({
  kind: z.literal("session-closed"),
});
const tcodeComputerUseRuntimeRetiredEventSchema = tcodeComputerUseOperationEventBaseSchema.extend({
  kind: z.literal("runtime-retired"),
});

export const tcodeComputerUseOperationEventSchema = z.discriminatedUnion("kind", [
  tcodeComputerUseTurnStartedEventSchema,
  tcodeComputerUseTurnCompletedEventSchema,
  tcodeComputerUseTurnFailedEventSchema,
  tcodeComputerUseToolScheduledEventSchema,
  tcodeComputerUseToolStartedEventSchema,
  tcodeComputerUseSessionClosedEventSchema,
  tcodeComputerUseRuntimeRetiredEventSchema,
]);
export type TCodeComputerUseOperationEvent = z.infer<typeof tcodeComputerUseOperationEventSchema>;

export const tcodeSessionEventTypeSchema = z.enum([
  "session.created",
  "session.resumed",
  "session.updated",
  "session.titleUpdated",
  "session.closed",
  "turn.started",
  "turn.steerQueued",
  "turn.steerDrained",
  "turn.completed",
  "turn.failed",
  "message.upserted",
  "message.removed",
  "part.started",
  "part.delta",
  "part.upserted",
  "part.removed",
  "model.streaming",
  "tool.updated",
  "permission.requested",
  "permission.resolved",
  "userInput.requested",
  "userInput.resolved",
  "checkpoint.created",
  "rewind.triggered",
  "streamRecovery.updated",
]);
export type TCodeSessionEventType = z.infer<typeof tcodeSessionEventTypeSchema>;

export const tcodeProtocolErrorDetailSchema = z
  .object({
    type: nonEmptyString,
    message: nonEmptyString,
    stack: z.string().optional(),
    code: z.string().optional(),
    detail: z.string().optional(),
    underlyingErrorMessage: z.string().optional(),
    underlyingErrorDetail: z.string().optional(),
    attribution: errorAttributionSchema.optional(),
    retryable: z.boolean().optional(),
    data: z.unknown().optional(),
  })
  .strict();
export const tcodeSessionCreatedEventPayloadSchema = z
  .object({
    mode: tcodeSessionModeSchema,
    contextWindow: z.number().int().nonnegative(),
  })
  .strict();
export const tcodeSessionResumedEventPayloadSchema = z
  .object({
    directory: nonEmptyString,
    interruptedToolCount: z.number().int().nonnegative(),
    messageCount: z.number().int().nonnegative(),
    partCount: z.number().int().nonnegative(),
    recoveredCompactTimelineCount: z.number().int().nonnegative().optional(),
    recoveredSteerInputCount: z.number().int().nonnegative().optional(),
    resumedTodoCount: z.number().int().nonnegative().optional(),
  })
  .strict();
export const tcodeSessionTitleUpdatedEventPayloadSchema = z
  .object({
    messageID: nonEmptyString.optional(),
    previousTitle: z.string(),
    source: z.enum(["default", "first_input", "generated", "custom"]),
    title: z.string(),
  })
  .strict();
export const tcodeTurnStartedEventPayloadSchema = z
  .object({
    // 兼容旧 CLI 在首条消息上发送的归因字段；保留可选声明，避免 strict 校验丢弃整条开始事件。
    isFirstMessage: z.boolean().optional(),
    // CLI 的高精度执行时间可含小数；漏声明会使 strict 校验丢弃整条开始事件。
    executionStartedAt: z.number().nonnegative().optional(),
    // CLI TurnStartedPayloadBase 新增的统计来源、工作流启动元数据与尾注下标。
    workflowLaunch: workflowLaunchMetaSchema.optional(),
    epilogueStart: z.number().int().nonnegative().optional(),
    turnNumber: z.number().int().nonnegative(),
    input: z.string(),
    inputId: nonEmptyString.optional(),
    queryId: nonEmptyString.optional(),
    inputSource: tcodeTurnInputSourceSchema.optional(),
    // CLI 已在开始事件中携带输入来源；漏声明会使严格校验拒绝会话事件，导致运行中摘要读取失败。
    inputOrigin: z.enum(["desktop", "mobile"]).optional(),
    inputVisibility: tcodeMessageVisibilitySchema.optional(),
    executionKind: z.enum(["agent", "controlOnly"]).optional(),
    targetId: nonEmptyString.optional(),
    messageId: nonEmptyString.optional(),
    foregroundExecutionId: nonEmptyString.optional(),
    intent: jsonObjectSchema.optional(),
    originMeta: jsonObjectSchema.optional(),
    // runtime 会透传后台唤醒来源，strict schema 必须同步声明以免丢弃整条事件。
    backgroundSource: z.enum(["bash", "subagent"]).optional(),
    attachments: z.array(jsonObjectSchema).optional(),
  })
  .strict();
const tcodeTurnSteerSourceSchema = z.enum(["plan_approval_feedback", "workflow_refine_feedback"]);
const tcodeTurnSteerCommandKindSchema = z.enum(["sendText", "sendGoalCommand", "compact"]);
const tcodeTurnSteerDeliverySchema = z.enum(["queue", "guide"]);

export const tcodeTurnSteerQueuedEventPayloadSchema = z
  .object({
    pendingInputId: nonEmptyString,
    inputId: nonEmptyString.optional(),
    queryId: nonEmptyString.optional(),
    input: z.string(),
    inputPreview: z.string(),
    inputSize: z.number().int().nonnegative(),
    commandKind: tcodeTurnSteerCommandKindSchema.optional(),
    source: tcodeTurnSteerSourceSchema.optional(),
    // Bugfix：CLI TurnSteerQueuedPayload 的字段漏声明会让 strict 校验丢弃整条排队事件。
    // inputPresentation 的取值由 CLI contracts 定义且 v3 消费方不读取；这里不复制枚举，
    // 避免 CLI 新增取值时再次整条丢弃。
    inputPresentation: nonEmptyString.optional(),
    automationId: nonEmptyString.optional(),
    toolDisallowlist: z.array(nonEmptyString).optional(),
    delivery: tcodeTurnSteerDeliverySchema.optional(),
    targetTurnId: nonEmptyString,
    queueLength: z.number().int().nonnegative(),
    intent: jsonObjectSchema.optional(),
  })
  .strict();
export const tcodeTurnSteerDrainedEventPayloadSchema = z
  .object({
    pendingInputIds: z.array(nonEmptyString),
    queryIds: z.array(nonEmptyString).optional(),
    targetTurnId: nonEmptyString,
    injectedMessageIds: z.array(nonEmptyString),
    drainedInputs: z
      .array(
        z
          .object({
            pendingInputId: nonEmptyString,
            messageId: nonEmptyString,
            text: z.string(),
            delivery: tcodeTurnSteerDeliverySchema.optional(),
            intent: jsonObjectSchema.optional(),
            toolDisallowlist: z.array(nonEmptyString).optional(),
          })
          .strict(),
      )
      .optional(),
  })
  .strict();
export const tcodeTurnCompletedEventPayloadSchema = z
  .object({
    response: z.string(),
    tokenCount: z.number().int().nonnegative(),
    usage: z.unknown().optional(),
    toolCallCount: z.number().int().nonnegative(),
    historyRoundCount: z.number().int().nonnegative().optional(),
    duration: z.number().nonnegative(),
    // runtime turn.completed 会附带 cacheStats，协议 schema 之前漏掉该字段。
    // strict 校验失败会让桌面端丢掉终态事件，表现为消息已完成但 UI 一直没有回复。
    cacheStats: z
      .object({
        totalMessages: z.number().int().nonnegative(),
        cachedMessages: z.number().int().nonnegative(),
        lastCacheHit: z.boolean(),
        cacheReadTokens: z.number().int().nonnegative().optional(),
      })
      .strict()
      .optional(),
    inputId: nonEmptyString.optional(),
    resultType: z.enum([
      "success",
      // "cancelled": 用户主动中断属于正常结束，复用 turn.completed 上报，避免被映射成 turn.failed。
      "cancelled",
      "error_max_turns",
      "error_max_budget",
      "error_during_execution",
      "error_max_tool_calls",
    ]),
    backgroundSubagentResultConsumed: z.boolean().optional(),
  })
  .strict();
export const tcodeTurnFailedEventPayloadSchema = z
  .object({
    error: tcodeProtocolErrorDetailSchema,
    turnPhase: z.string(),
    inputId: nonEmptyString.optional(),
    backgroundSubagentResultConsumed: z.boolean().optional(),
  })
  .strict();
export const tcodeMessageUpsertedEventPayloadSchema = z
  .object({
    content: z.string(),
    attachments: z.array(z.unknown()).optional(),
    toolCalls: z.array(z.unknown()).optional(),
    type: z.string().optional(),
    compactBoundary: z.unknown().optional(),
  })
  .strict();
export const tcodeMessageRemovedEventPayloadSchema = z
  .object({
    messageId: nonEmptyString,
    reason: z.string().optional(),
  })
  .strict();
export const tcodeMessagePartDeltaEventPayloadSchema = z
  .object({
    messageId: nonEmptyString,
    partId: nonEmptyString,
    field: z.enum(["text", "reasoning", "input", "output"]).optional(),
    delta: z.string(),
  })
  .strict();
export const tcodeMessagePartUpsertedEventPayloadSchema = z
  .object({
    part: tcodeMessagePartSchema,
  })
  .strict();
export const tcodeMessagePartRemovedEventPayloadSchema = z
  .object({
    messageId: nonEmptyString,
    partId: nonEmptyString,
    reason: z.string().optional(),
  })
  .strict();
const tcodeToolCallBasePayloadSchema = z
  .object({
    toolCallId: nonEmptyString,
    toolName: z.string().optional(),
    parentToolCallId: nonEmptyString.optional(),
    source: z.enum(["subagent"]).optional(),
    agentId: nonEmptyString.optional(),
    agentType: nonEmptyString.optional(),
    // subagent mirror 会携带后台归因；strict schema 漏字段会让 session/event 整条被丢弃。
    background: z.boolean().optional(),
    childSessionId: nonEmptyString.optional(),
    childToolCallId: nonEmptyString.optional(),
    description: z.string().optional(),
  })
  .strict();

export const tcodeToolUpdatedEventPayloadSchema = z.discriminatedUnion("kind", [
  tcodeToolCallBasePayloadSchema
    .extend({
      kind: z.literal("scheduled"),
      // 修复：CLI 调度事件已携带所属消息 ID；漏声明会让严格校验丢弃整条事件。
      assistantMessageId: nonEmptyString.optional(),
      toolName: nonEmptyString,
      input: z.unknown().optional(),
      inputByteLength: z.number().int().nonnegative().optional(),
      inputOmitted: z.boolean().optional(),
      inputRef: z.literal("model_stream").optional(),
      dependencies: z.array(nonEmptyString).optional(),
      parallelGroupIndex: z.number().int().nonnegative().optional(),
      canRunParallel: z.boolean().optional(),
      schedule: jsonObjectSchema.optional(),
    })
    .strict(),
  tcodeToolCallBasePayloadSchema
    .extend({
      kind: z.literal("started"),
      startedAt: protocolInstantSchema,
    })
    .strict(),
  tcodeToolCallBasePayloadSchema
    .extend({
      kind: z.literal("progress"),
      elapsedMs: z.number().nonnegative().optional(),
      pid: z.number().int().optional(),
      stdoutBytes: z.number().int().nonnegative().optional(),
      stderrBytes: z.number().int().nonnegative().optional(),
      outputBytes: z.number().int().nonnegative().optional(),
      outputPreview: executionOutputPreviewSchema.optional(),
      stdoutTail: z.string().optional(),
      stderrTail: z.string().optional(),
    })
    .strict(),
  tcodeToolCallBasePayloadSchema
    .extend({
      kind: z.literal("result"),
      result: tcodeToolResultObjectSchema,
      duration: z.number().nonnegative(),
    })
    .strict(),
  tcodeToolCallBasePayloadSchema
    .extend({
      kind: z.literal("error"),
      error: tcodeProtocolErrorDetailSchema,
    })
    .strict(),
  z
    .object({
      kind: z.literal("batch"),
      toolCallIds: z.array(nonEmptyString),
      successCount: z.number().int().nonnegative(),
      errorCount: z.number().int().nonnegative(),
    })
    .strict(),
  tcodeToolCallBasePayloadSchema
    .extend({
      kind: z.literal("raw"),
      payload: jsonObjectSchema,
    })
    .strict(),
]);
export const tcodePermissionRequestedEventPayloadSchema = z
  .object({
    requestId: nonEmptyString.optional(),
    toolCallId: nonEmptyString,
    toolName: nonEmptyString,
    riskLevel: z.enum(["low", "medium", "high", "critical"]),
    reason: z.string(),
    input: z.unknown(),
    suggestedPermissionUpdates: z.array(tcodePermissionUpdateSchema).optional(),
    origin: tcodeInteractionRequestOriginSchema.optional(),
    options: z.array(tcodePermissionOptionSchema).min(1),
    childSessionId: nonEmptyString.optional(),
    background: z.boolean().optional(),
  })
  .strict();
export const tcodePermissionResolvedEventPayloadSchema = z
  .object({
    requestId: nonEmptyString.optional(),
    toolCallId: nonEmptyString,
    toolName: nonEmptyString.optional(),
    decision: tcodePermissionDecisionSchema.optional(),
    reason: z.string().optional(),
    modifiedInput: z.unknown().optional(),
    inputSummary: z.unknown().optional(),
    childSessionId: nonEmptyString.optional(),
    background: z.boolean().optional(),
  })
  .strict();
export const tcodeUserInputRequestedEventPayloadSchema = z
  .object({
    requestId: nonEmptyString,
    prompt: z.string(),
    inputType: z.enum(["text", "choice", "confirm"]).optional(),
    choices: z.array(z.string()).optional(),
  })
  .strict();
export const tcodeUserInputResolvedEventPayloadSchema = z
  .object({
    requestId: nonEmptyString,
    value: z.unknown().optional(),
    cancelled: z.boolean().optional(),
  })
  .strict();
export const tcodeSessionClosedEventPayloadSchema = z
  .object({
    reason: z.string().optional(),
  })
  .strict();

function tcodeSessionEventEnvelopeFor<T extends TCodeSessionEventType>(
  type: T,
  payload: z.ZodTypeAny,
) {
  return tcodeEventEnvelopeSchema.extend({
    type: z.literal(type),
    payload: payload.optional(),
  });
}

export const tcodeSessionEventSchema = z.discriminatedUnion("type", [
  tcodeSessionEventEnvelopeFor("session.created", tcodeSessionCreatedEventPayloadSchema),
  tcodeSessionEventEnvelopeFor("session.resumed", tcodeSessionResumedEventPayloadSchema),
  tcodeSessionEventEnvelopeFor("session.updated", jsonObjectSchema),
  tcodeSessionEventEnvelopeFor("session.titleUpdated", tcodeSessionTitleUpdatedEventPayloadSchema),
  tcodeSessionEventEnvelopeFor("session.closed", tcodeSessionClosedEventPayloadSchema),
  tcodeSessionEventEnvelopeFor("turn.started", tcodeTurnStartedEventPayloadSchema),
  tcodeSessionEventEnvelopeFor("turn.steerQueued", tcodeTurnSteerQueuedEventPayloadSchema),
  tcodeSessionEventEnvelopeFor("turn.steerDrained", tcodeTurnSteerDrainedEventPayloadSchema),
  tcodeSessionEventEnvelopeFor("turn.completed", tcodeTurnCompletedEventPayloadSchema),
  tcodeSessionEventEnvelopeFor("turn.failed", tcodeTurnFailedEventPayloadSchema),
  tcodeSessionEventEnvelopeFor("message.upserted", tcodeMessageUpsertedEventPayloadSchema),
  tcodeSessionEventEnvelopeFor("message.removed", tcodeMessageRemovedEventPayloadSchema),
  tcodeSessionEventEnvelopeFor("part.started", tcodeMessagePartUpsertedEventPayloadSchema),
  tcodeSessionEventEnvelopeFor("part.delta", tcodeMessagePartDeltaEventPayloadSchema),
  tcodeSessionEventEnvelopeFor("part.upserted", tcodeMessagePartUpsertedEventPayloadSchema),
  tcodeSessionEventEnvelopeFor("part.removed", tcodeMessagePartRemovedEventPayloadSchema),
  tcodeSessionEventEnvelopeFor("model.streaming", tcodeModelStreamingEventPayloadSchema),
  tcodeSessionEventEnvelopeFor("tool.updated", tcodeToolUpdatedEventPayloadSchema),
  tcodeSessionEventEnvelopeFor("permission.requested", tcodePermissionRequestedEventPayloadSchema),
  tcodeSessionEventEnvelopeFor("permission.resolved", tcodePermissionResolvedEventPayloadSchema),
  tcodeSessionEventEnvelopeFor("userInput.requested", tcodeUserInputRequestedEventPayloadSchema),
  tcodeSessionEventEnvelopeFor("userInput.resolved", tcodeUserInputResolvedEventPayloadSchema),
  tcodeSessionEventEnvelopeFor("checkpoint.created", jsonObjectSchema),
  tcodeSessionEventEnvelopeFor("rewind.triggered", jsonObjectSchema),
  tcodeSessionEventEnvelopeFor("streamRecovery.updated", jsonObjectSchema),
]);
export type TCodeSessionEvent = z.infer<typeof tcodeSessionEventSchema>;

export const tcodeSessionEventsResultSchema = z
  .object({
    events: z.array(tcodeSessionEventSchema),
  })
  .strict();
export const tcodeSessionMessagesResultSchema = z
  .object({
    messages: z.array(tcodeMessageWithPartsSchema),
  })
  .strict();
export const tcodeStateUpdatedNotificationSchema = z
  .object({
    type: z.literal("state.updated"),
    scope: z.enum(["server", "workspace", "session"]),
    workspace: tcodeWorkspaceRefSchema.optional(),
    sessionId: nonEmptyString.optional(),
    revision: z.number().int().nonnegative(),
    reason: z.string().optional(),
    patch: z.unknown(),
  })
  .strict();
export type TCodeStateUpdatedNotification = z.infer<typeof tcodeStateUpdatedNotificationSchema>;

export const tcodeSessionSubscribeParamsSchema = z
  .object({
    sessionId: nonEmptyString,
    deliveryKind: tcodeDeliveryKindSchema,
    afterSeq: z.number().int().nonnegative().optional(),
    includeSnapshot: z.boolean().default(false),
  })
  .strict();
export type TCodeSessionSubscribeParams = z.infer<typeof tcodeSessionSubscribeParamsSchema>;

export const tcodeSessionSubscribeResultSchema = z
  .object({
    sessionId: nonEmptyString,
    eventSeq: z.number().int().nonnegative(),
    events: z.array(tcodeSessionEventSchema),
    snapshot: tcodeSessionStateSnapshotSchema.optional(),
  })
  .strict();
export const tcodeSessionListResultSchema = z
  .object({
    sessions: z.array(tcodeSessionInfoSchema),
  })
  .strict();

const tcodeSessionSubagentBaseSchema = z
  .object({
    childSessionId: nonEmptyString,
    agentId: nonEmptyString.optional(),
    toolCallId: nonEmptyString.optional(),
    subagentType: nonEmptyString,
    title: nonEmptyString,
    summary: z.string().optional(),
    startedAt: z.number().int().nonnegative().optional(),
    endedAt: z.number().int().nonnegative().optional(),
  })
  .strict();

export const tcodeSessionRunningSubagentSchema = tcodeSessionSubagentBaseSchema.extend({
  status: z.enum(["running", "waiting", "blocked"]),
});
export type TCodeSessionRunningSubagent = z.infer<typeof tcodeSessionRunningSubagentSchema>;

export const tcodeSessionEndedSubagentSchema = tcodeSessionSubagentBaseSchema.extend({
  status: z.enum(["success", "failed", "cancelled", "lost"]),
});
export type TCodeSessionEndedSubagent = z.infer<typeof tcodeSessionEndedSubagentSchema>;

export const tcodeSessionSubagentsResultSchema = z
  .object({
    revision: z.number().int().nonnegative(),
    childSessionIds: z.array(nonEmptyString),
    running: z.array(tcodeSessionRunningSubagentSchema),
    ended: z
      .object({
        total: z.number().int().nonnegative(),
        items: z.array(tcodeSessionEndedSubagentSchema),
        nextCursor: nonEmptyString.optional(),
      })
      .strict(),
  })
  .strict();
export type TCodeSessionSubagentsResult = z.infer<typeof tcodeSessionSubagentsResultSchema>;

/** 服务端 feature key 的取值域在协议里的 zod 形态（packages/shared/src/dynamic-workflow-feature.ts）。 */
export const tcodeDynamicWorkflowModeSchema = z.enum(DYNAMIC_WORKFLOW_MODES);

// 普通任务门面在支持项目的 Host 中收口到 V4 创建；此协议保留历史导入和旧 Host 兼容。
// sessionId 的导入或原生命令证明校验仍由创建所有者执行，不能通过添加宽松字段绕过。
export const tcodeSessionCreateParamsSchema = z
  .object({
    /** Host 为本次运行解析的附加目录，不构成新的文件授权。 */
    additionalDirectories: z.array(nonEmptyString).max(256).optional(),
    sessionId: nonEmptyString.optional(),
    workspace: tcodeWorkspaceRefSchema,
    parentSessionId: nonEmptyString.optional(),
    mode: tcodeSessionModeSchema.optional(),
    model: modelSelectionSchema.optional(),
    persistence: tcodeSessionPersistenceSchema.optional(),
    thoughtLevel: nonEmptyString.optional(),
    titleGenerationEnabled: z.boolean().optional(),
    mcpServers: z.array(tcodeProtocolMcpServerSchema).optional(),
    toolAllowlist: z.array(nonEmptyString).optional(),
    toolDenylist: z.array(nonEmptyString).optional(),
    importedHistory: tcodeSessionImportHistorySchema.optional(),
    // host 只按本地服务装配/远程/端形态决定是否注册工具，不读取灰度；
    // 缺省不下发 = 不注册；灰度与套餐准入在实际创建的 Host handler 校验。
    offPeakToolEnabled: z.boolean().optional(),
    // 动态工作流灰度：与 offPeakToolEnabled 同一
    // 模式——host 裁决后下发，缺省不下发 = 不注册工作流工具簇（fail-closed）。
    dynamicWorkflowEnabled: z.boolean().optional(),

    // 灰度 mode 随布尔同行下发（launch.md「On demand: activation」）：`onDemand` 让 CLI 把十个
    // 工具推迟到会话首次 `/workflow` 才注册；缺席 = 按布尔行事（alwaysOn），供旧 Host 配对。
    dynamicWorkflowMode: tcodeDynamicWorkflowModeSchema.optional(),
  })
  .strict();
export type TCodeSessionCreateParams = z.infer<typeof tcodeSessionCreateParamsSchema>;

export const tcodeSessionResumeParamsSchema = z
  .object({
    /** Host 为本次运行解析的附加目录，不构成新的文件授权。 */
    additionalDirectories: z.array(nonEmptyString).max(256).optional(),
    sessionId: nonEmptyString,
    workspace: tcodeWorkspaceRefSchema.optional(),
    // 旧 session 尚无 runtime/model_selection entry 时，由同 task 的索引元数据提供迁移 hint。
    thoughtLevel: nonEmptyString.optional(),
    mcpServers: z.array(tcodeProtocolMcpServerSchema).optional(),
    // 冷恢复重建 runtime 时必须沿用 create 的工具面约束（否则会绕过 allow/deny，尤其 CUA 会话）。
    toolAllowlist: z.array(nonEmptyString).optional(),
    toolDenylist: z.array(nonEmptyString).optional(),
    // 与 create 同语义；resume 不带会导致冷恢复丢 Off-Peak 工具面。
    offPeakToolEnabled: z.boolean().optional(),
    // 与 create 同语义；resume 不带会导致冷恢复丢工作流工具簇。
    dynamicWorkflowEnabled: z.boolean().optional(),

    dynamicWorkflowMode: tcodeDynamicWorkflowModeSchema.optional(),
  })
  .strict();
export type TCodeSessionResumeParams = z.infer<typeof tcodeSessionResumeParamsSchema>;

export const tcodeSessionListParamsSchema = z
  .object({
    workspace: tcodeWorkspaceRefSchema.optional(),
    // 显式身份查询包含隐藏会话；普通列表仍只返回主任务，避免索引修复激活 runtime。
    sessionIds: z.array(nonEmptyString).min(1).max(64).optional(),
    includeArchived: z.boolean().default(false),
    limit: z.number().int().positive().optional(),
  })
  .strict();
export type TCodeSessionListParams = z.infer<typeof tcodeSessionListParamsSchema>;

export const tcodeSessionSubagentsParamsSchema = z
  .object({
    sessionId: nonEmptyString,
    endedCursor: nonEmptyString.optional(),
    endedLimit: z.number().int().positive().max(100).default(20),
  })
  .strict();
export type TCodeSessionSubagentsParams = z.infer<typeof tcodeSessionSubagentsParamsSchema>;

export const tcodeUsageStatsParamsSchema = z
  .object({
    range: z.enum(APP_USAGE_RANGES),
    timeZone: z.string().optional(),
  })
  .strict();
export const tcodeUsageStatsResultSchema = appUsageSnapshotSchema;
export const tcodeTaskTokenUsageParamsSchema = z
  .object({
    sessionId: nonEmptyString,
  })
  .strict();
export const tcodeTaskTokenUsageResultSchema = z
  .object({
    sessionId: nonEmptyString,
    totalTokens: z.number().int().nonnegative(),
    inputTokens: z.number().int().nonnegative(),
    outputTokens: z.number().int().nonnegative(),
    reasoningTokens: z.number().int().nonnegative(),
    cacheCreationTokens: z.number().int().nonnegative(),
    cacheReadTokens: z.number().int().nonnegative(),
    modelRequestCount: z.number().int().nonnegative(),
    modelErrorCount: z.number().int().nonnegative(),
    inputBaselineBySource: z.record(z.string(), z.number().int().nonnegative()),
  })
  .strict();
export type TCodeTaskTokenUsageResult = z.infer<typeof tcodeTaskTokenUsageResultSchema>;

export const tcodeSessionReadParamsSchema = z
  .object({
    sessionId: nonEmptyString,
    deliveryKind: tcodeDeliveryKindSchema.optional(),
    messageLimit: z.number().int().positive().optional(),
    afterSeq: z.number().int().nonnegative().optional(),
    // "index"：仅 task index resync 使用，返回剥离 tool/reasoning/data URL 大载荷的同结构 snapshot，
    // 结果禁止回写 UI 状态；缺省等同 "full"。
    contentProfile: z.enum(["full", "index"]).optional(),
  })
  .strict();
export type TCodeSessionReadParams = z.infer<typeof tcodeSessionReadParamsSchema>;

export const tcodeSessionMessagesParamsSchema = z
  .object({
    sessionId: nonEmptyString,
    afterMessageId: nonEmptyString.optional(),
    limit: z.number().int().positive().optional(),
    // 缺省保留最近历史窗口；forward 从 cursor 后最早消息开始分页。
    direction: z.enum(["forward", "backward"]).optional(),
  })
  .strict();
export type TCodeSessionMessagesParams = z.infer<typeof tcodeSessionMessagesParamsSchema>;

export const tcodeSessionEventsParamsSchema = z
  .object({
    sessionId: nonEmptyString,
    afterSeq: z.number().int().nonnegative().optional(),
    limit: z.number().int().positive().optional(),
  })
  .strict();
export type TCodeSessionEventsParams = z.infer<typeof tcodeSessionEventsParamsSchema>;

export const tcodeSessionRuntimePreferencesScopeSchema = z.enum([
  "runtime-materialization",
  "user-execution",
]);
export type TCodeSessionRuntimePreferencesScope = z.infer<
  typeof tcodeSessionRuntimePreferencesScopeSchema
>;

export const tcodeSubagentsReadRuntimeConfigParamsSchema = z
  .object({ sessionId: nonEmptyString })
  .strict();

// session/readReplyLanguage：CLI 收集输入附件时读取 Agent 回复语言设置（docs/i18n/agent-reply-language.md）。
// Host 从内存同步应答；没有设置或不支持该设置的 Host（远端、Web）回答 null。值是 Host 级的，不带 workspace。
export const TCODE_REPLY_LANGUAGE_REQUEST_TIMEOUT_MS = 2_000;
export const tcodeSessionReadReplyLanguageParamsSchema = z
  .object({ sessionId: nonEmptyString })
  .strict();
export const tcodeSessionReadReplyLanguageResultSchema = z
  .object({ language: replyLanguageSchema.nullable() })
  .strict();

export const TCODE_SESSION_RUNTIME_PREFERENCES_REQUEST_TIMEOUT_MS = 15_000;

export const tcodeSessionRequestRuntimePreferencesParamsSchema = z
  .object({
    sessionId: nonEmptyString,
    scope: tcodeSessionRuntimePreferencesScopeSchema,
    workspace: tcodeWorkspaceRefSchema.optional(),
    /** CLI依据持久化父链给出的目录来源；原sessionId仍是当前会话。 */
    directorySessionId: nonEmptyString.optional(),
  })
  .strict();
export type TCodeSessionRequestRuntimePreferencesParams = z.infer<
  typeof tcodeSessionRequestRuntimePreferencesParamsSchema
>;

export const DEFAULT_TCODE_MODEL_CONTEXT_BUDGET_STRATEGY = "preflight-v1" as const;

// 3.12.2：legacy 仅为旧协议接收兼容；Runtime 一律归一为上面的共享默认策略。
export const tcodeModelContextBudgetStrategySchema = z.enum(["legacy", "preflight-v1"]);
export type TCodeModelContextBudgetStrategy = z.infer<typeof tcodeModelContextBudgetStrategySchema>;

export const tcodeSessionRuntimePreferencesResultSchema = z
  .object({
    /** Host 为本次运行解析的附加目录，不构成新的文件授权。 */
    additionalDirectories: z.array(nonEmptyString).max(256).optional(),
    nativeSearchEnhancementsEnabled: z.boolean(),
    toolSearchMode: appToolSearchModeSchema.default("off"),
    // 旧 Host 缺席即关闭；CLI 只在创建或冷恢复 runtime 时读取。
    totalTokensReminderEnabled: z.boolean().default(false),
    // Agent 是否总在后台运行；旧 Host 缺席即按产品缺省开启。CLI 只在创建或冷恢复 runtime 时读取。
    agentAlwaysBackgroundEnabled: z.boolean().default(true),
    // 联网工具默认关闭；旧 Host 缺少字段时同样按关闭处理，避免会话意外获得联网能力。
    webFetchEnabled: z.boolean().default(false),
    // 内网访问同样默认关闭；旧 Host 缺少字段时按关闭处理，WebFetch 继续只访问公网。
    webFetchPrivateNetworkEnabled: z.boolean().default(false),
    webSearchEnabled: z.boolean().default(false),
    subagentRuntimeConfigEnabled: z.boolean().optional(),
    // 旧 Host 缺席即不注册 App 控制工具；只由 Host 装配能力声明。
    appControlEnabled: z.boolean().optional(),
    memoryEnabled: z.boolean().default(false),
    askUserQuestionAutoResolutionEnabled: z.boolean().default(true),
    integratedTerminalShell: integratedTerminalShellSelectionSchema.optional(),
    // 兼容旧 Host：缺少字段时在协议解析边界使用当前默认策略。
    modelContextBudgetStrategy: tcodeModelContextBudgetStrategySchema.default(
      DEFAULT_TCODE_MODEL_CONTEXT_BUDGET_STRATEGY,
    ),
  })
  .strict();
export type TCodeSessionRuntimePreferencesResult = z.infer<
  typeof tcodeSessionRuntimePreferencesResultSchema
>;

/**
 * App 在提交 prompt 前只读采集的 IAB 可见状态。该字段只用于 provider-visible
 * ambient context，不进入用户可见 transcript；内容有界，禁止携带页面正文或凭据。
 */
export const tcodeBrowserAmbientContextSchema = z
  .object({
    tabCount: z.number().int().positive().max(100),
    currentUrl: z.string().trim().min(1).max(4096).optional(),
  })
  .strict();
export type TCodeBrowserAmbientContext = z.infer<typeof tcodeBrowserAmbientContextSchema>;

export const tcodeSessionSendParamsSchema = z
  .object({
    sessionId: nonEmptyString,
    modelSelection: modelSelectionSchema.optional(),
    modelSelectionBasis: modelSelectionSchema.optional(),
    modelExecution: modelExecutionSchema.optional(),
    inputId: nonEmptyString.optional(),
    queryId: nonEmptyString.optional(),
    content: z.string(),
    attachments: z.array(jsonObjectSchema).optional(),
    browserAmbientContext: tcodeBrowserAmbientContextSchema.optional(),
    expectedRevision: z.number().int().nonnegative().optional(),
    expectedProviderRevision: nonEmptyString.optional(),
    automationId: nonEmptyString.optional(),
    offPeakTaskId: nonEmptyString.optional(),
    offPeakRunType: z.enum(["init", "resume"]).optional(),
    toolDenylist: z.array(nonEmptyString).optional(),
  })
  .strict()
  .superRefine((payload, context) => {
    if (payload.automationId && payload.offPeakTaskId) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "automationId and offPeakTaskId are mutually exclusive",
      });
    }
    if (payload.offPeakRunType && !payload.offPeakTaskId) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "offPeakRunType requires offPeakTaskId",
        path: ["offPeakRunType"],
      });
    }
    if (payload.modelExecution && !payload.modelSelection) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "modelExecution requires modelSelection",
        path: ["modelExecution"],
      });
    }
  });
export const tcodeSessionSendResultSchema = z
  .object({
    sessionId: nonEmptyString,
    accepted: z.literal(true),
    stateRevision: z.number().int().nonnegative(),
  })
  .strict();
export type TCodeSessionSendResult = z.infer<typeof tcodeSessionSendResultSchema>;

export const tcodeSessionHistoryTargetSchema = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("turn"),
      turnIndex: z.number().int().nonnegative(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("message"),
      messageId: nonEmptyString,
    })
    .strict(),
  z
    .object({
      kind: z.literal("checkpoint"),
      checkpointId: nonEmptyString,
    })
    .strict(),
  z
    .object({
      kind: z.literal("latestCheckpoint"),
    })
    .strict(),
]);
export type TCodeSessionHistoryTarget = z.infer<typeof tcodeSessionHistoryTargetSchema>;

export const tcodeSessionForkParamsSchema = z
  .object({
    sessionId: nonEmptyString,
    target: tcodeSessionHistoryTargetSchema.default({
      kind: "latestCheckpoint",
    }),
    expectedRevision: z.number().int().nonnegative().optional(),
  })
  .strict();
export type TCodeSessionForkParams = z.infer<typeof tcodeSessionForkParamsSchema>;

export const tcodeSessionForkResultSchema = z
  .object({
    forkedSessionId: nonEmptyString,
    parentSessionId: nonEmptyString.optional(),
    targetMessageId: nonEmptyString.optional(),
    targetCheckpointId: nonEmptyString.optional(),
    response: z.string(),
    snapshot: tcodeSessionStateSnapshotSchema,
  })
  .strict();
export type TCodeSessionForkResult = z.infer<typeof tcodeSessionForkResultSchema>;

export const tcodeSessionCompactParamsSchema = z
  .object({
    sessionId: nonEmptyString,
    inputId: nonEmptyString.optional(),
    instructions: z.string().optional(),
    expectedRevision: z.number().int().nonnegative().optional(),
  })
  .strict();
export type TCodeSessionCompactParams = z.infer<typeof tcodeSessionCompactParamsSchema>;

export const tcodeSessionCompactResultSchema = z
  .object({
    response: z.string(),
    snapshot: tcodeSessionStateSnapshotSchema,
    compact: z
      .object({
        state: z.enum(["accepted", "already_running"]),
        inputId: nonEmptyString.optional(),
        operationId: nonEmptyString.optional(),
      })
      .strict()
      .optional(),
  })
  .strict();
export type TCodeSessionCompactResult = z.infer<typeof tcodeSessionCompactResultSchema>;

export const tcodeSessionGoalActionSchema = z.enum([
  "show",
  "set",
  "replace",
  "pause",
  "resume",
  "clear",
]);
export type TCodeSessionGoalAction = z.infer<typeof tcodeSessionGoalActionSchema>;

export const tcodeSessionGoalParamsSchema = z
  .object({
    sessionId: nonEmptyString,
    inputId: nonEmptyString.optional(),
    action: tcodeSessionGoalActionSchema,
    objective: z.string().optional(),
    expectedRevision: z.number().int().nonnegative().optional(),
  })
  .strict();
export type TCodeSessionGoalParams = z.infer<typeof tcodeSessionGoalParamsSchema>;

export const tcodeSessionGoalResultSchema = z
  .object({
    response: z.string(),
    snapshot: tcodeSessionStateSnapshotSchema,
    startedTurn: z.boolean().optional(),
  })
  .strict();
export type TCodeSessionGoalResult = z.infer<typeof tcodeSessionGoalResultSchema>;

export const tcodeSessionStopParamsSchema = z
  .object({
    sessionId: nonEmptyString,
  })
  .strict();
const tcodeBackgroundTaskInfoStatusSchema = z.enum([
  "running",
  "completed",
  "failed",
  "timed_out",
  "cancelled",
  "spawn_error",
  "lost",
]);

export const tcodeBackgroundTaskInfoSchema = z
  .object({
    taskId: nonEmptyString,
    toolCallId: nonEmptyString.optional(),
    toolName: nonEmptyString.optional(),
    taskKind: z.enum(["bash", "subagent"]).optional(),
    blocked: z.boolean().optional(),
    blockedReason: z.string().optional(),
    cancellable: z.boolean().optional(),
    cancelRequestedAt: protocolInstantSchema.optional(),
    command: z.string().optional(),
    description: z.string().optional(),
    status: tcodeBackgroundTaskInfoStatusSchema,
    pid: z.number().int().positive().optional(),
    startedAt: protocolInstantSchema.optional(),
    completedAt: protocolInstantSchema.optional(),
    outputPath: z.string().optional(),
    stderrPersistedOutputPath: z.string().optional(),
    stdoutPersistedOutputPath: z.string().optional(),
    outputBytes: z.number().int().nonnegative().optional(),
    outputTruncated: z.boolean().optional(),
    outputTail: z.string().optional(),
    stderrBytes: z.number().int().nonnegative().optional(),
    stderrTail: z.string().optional(),
    stdoutBytes: z.number().int().nonnegative().optional(),
    stdoutTail: z.string().optional(),
    terminalId: nonEmptyString.optional(),
  })
  .strict();
export const tcodeSessionCancelBackgroundTaskParamsSchema = z
  .object({
    sessionId: nonEmptyString,
    taskId: nonEmptyString,
  })
  .strict();
export type TCodeSessionCancelBackgroundTaskParams = z.infer<
  typeof tcodeSessionCancelBackgroundTaskParamsSchema
>;

export const tcodeSessionCancelBackgroundTaskResultSchema = z
  .object({
    cancelled: z.boolean(),
    reason: z.string().optional(),
    snapshot: tcodeBackgroundTaskInfoSchema.optional(),
    status: tcodeBackgroundTaskInfoStatusSchema,
    taskId: nonEmptyString,
  })
  .strict();
export type TCodeSessionCancelBackgroundTaskResult = z.infer<
  typeof tcodeSessionCancelBackgroundTaskResultSchema
>;

export const tcodeSessionSetModelParamsSchema = z
  .object({
    sessionId: nonEmptyString,
    model: modelSelectionSchema,
    expectedRevision: z.number().int().nonnegative().optional(),
    persistAsWorkspaceLastUsed: z.boolean().default(true),
  })
  .strict();
export type TCodeSessionSetModelParams = z.infer<typeof tcodeSessionSetModelParamsSchema>;

export const tcodeSessionSetThoughtLevelParamsSchema = z
  .object({
    sessionId: nonEmptyString,
    thoughtLevel: nonEmptyString.optional(),
    expectedRevision: z.number().int().nonnegative().optional(),
    persistAsWorkspaceLastUsed: z.boolean().default(true),
  })
  .strict();
export type TCodeSessionSetThoughtLevelParams = z.infer<
  typeof tcodeSessionSetThoughtLevelParamsSchema
>;

export const tcodeSessionSetModeParamsSchema = z
  .object({
    sessionId: nonEmptyString,
    mode: tcodeSessionModeSchema,
    expectedRevision: z.number().int().nonnegative().optional(),
  })
  .strict();
export type TCodeSessionSetModeParams = z.infer<typeof tcodeSessionSetModeParamsSchema>;

export const tcodeSessionCloseParamsSchema = z
  .object({
    sessionId: nonEmptyString,
    expectedPersistence: tcodeSessionPersistenceSchema.optional(),
  })
  .strict();
export type TCodeSessionCloseParams = z.infer<typeof tcodeSessionCloseParamsSchema>;
export const tcodeSessionCloseResultSchema = z
  .object({
    closed: z.boolean().optional(),
  })
  .strict();
export type TCodeSessionCloseResult = z.infer<typeof tcodeSessionCloseResultSchema>;
/**
 * 卸载 cwd 位于 directory 内的全部驻留会话；任一会话忙时全部不卸载（docs/git/worktree.md §8.3）。
 * 随 worktreeCwd 能力提供。
 */
export const tcodeSessionReleaseUnderDirectoryParamsSchema = z
  .object({ directory: nonEmptyString })
  .strict();
export type TCodeSessionReleaseUnderDirectoryParams = z.infer<
  typeof tcodeSessionReleaseUnderDirectoryParamsSchema
>;
export const tcodeSessionReleaseUnderDirectoryResultSchema = z
  .object({ released: z.array(nonEmptyString), busy: z.array(nonEmptyString) })
  .strict();
export type TCodeSessionReleaseUnderDirectoryResult = z.infer<
  typeof tcodeSessionReleaseUnderDirectoryResultSchema
>;
export const tcodeWorkspaceReadPresentationParamsSchema = z
  .object({ workspace: tcodeWorkspaceRefSchema })
  .strict();
export const tcodeWorkspacePresentationSchema = z
  .object({
    workspace: tcodeWorkspaceRefSchema,
    mode: tcodeSessionModeSchema,
    slashCommands: z.array(tcodeSlashCommandSchema),
  })
  .strict();
export type TCodeWorkspacePresentation = z.infer<typeof tcodeWorkspacePresentationSchema>;
const workspaceHookSha256DigestSchema = z.string().regex(/^[a-f0-9]{64}$/u);
export const tcodeWorkspaceHookTrustGrantParamsSchema = z
  .object({
    workspace: tcodeWorkspaceRefSchema,
    bundleDigest: workspaceHookSha256DigestSchema,
    hookDeclarationDigest: workspaceHookSha256DigestSchema,
  })
  .strict();
export type TCodeWorkspaceHookTrustGrantParams = z.infer<
  typeof tcodeWorkspaceHookTrustGrantParamsSchema
>;
export const tcodeWorkspaceHookTrustGrantReasonCodeSchema = z.enum([
  "workspace_hooks_blocked_by_policy",
  "workspace_hooks_bundle_changed",
  "workspace_hooks_snapshot_mismatch",
  "workspace_hooks_policy_requires_pretrust",
  "workspace_hooks_trust_store_corrupt",
  "workspace_hooks_config_unreadable",
  // 入口脚本不存在或无法读取，没有可审核的内容（docs/specs/workspace-hook-trust.md D24）。
  "workspace_hook_script_unavailable",
]);
export type TCodeWorkspaceHookTrustGrantReasonCode = z.infer<
  typeof tcodeWorkspaceHookTrustGrantReasonCodeSchema
>;
export const tcodeWorkspaceHookTrustGrantResultSchema = z
  .object({
    accepted: z.boolean(),
    reasonCode: tcodeWorkspaceHookTrustGrantReasonCodeSchema.optional(),
  })
  .strict();
export type TCodeWorkspaceHookTrustGrantResult = z.infer<
  typeof tcodeWorkspaceHookTrustGrantResultSchema
>;
const tcodeWorkspaceModelToolCallSchema = z
  .object({
    id: nonEmptyString,
    name: nonEmptyString,
    input: z.unknown(),
  })
  .strict();
const tcodeWorkspaceModelMessageSchema = z.discriminatedUnion("role", [
  z.object({ role: z.literal("system"), content: z.string() }).strict(),
  z.object({ role: z.literal("user"), content: z.string() }).strict(),
  z
    .object({
      role: z.literal("assistant"),
      content: z.string(),
      toolCalls: z.array(tcodeWorkspaceModelToolCallSchema).optional(),
    })
    .strict(),
  z
    .object({
      role: z.literal("tool"),
      content: z.string(),
      toolCallId: nonEmptyString,
      toolName: nonEmptyString,
      isError: z.boolean().optional(),
    })
    .strict(),
]);
const tcodeWorkspaceModelToolSchema = z
  .object({
    name: nonEmptyString,
    description: z.string().optional(),
    inputSchema: z.record(z.string(), z.unknown()),
  })
  .strict();

export const tcodeWorkspaceGenerateTextParamsSchema = z
  .object({
    workspace: tcodeWorkspaceRefSchema,
    selection: modelSelectionSchema,
    prompt: nonEmptyString.optional(),
    messages: z.array(tcodeWorkspaceModelMessageSchema).min(1).optional(),
    tools: z.array(tcodeWorkspaceModelToolSchema).optional(),
    querySource: nonEmptyString,
    maxOutputTokens: z.number().int().positive().optional(),
    operationId: nonEmptyString.optional(),
  })
  .strict()
  .refine((value) => value.prompt !== undefined || value.messages !== undefined, {
    message: "prompt 或 messages 至少需要提供一个",
  });
export const tcodeWorkspaceGenerateTextResultSchema = z
  .object({
    text: z.string(),
    selection: modelSelectionSchema,
    toolCalls: z.array(tcodeWorkspaceModelToolCallSchema).optional(),
    // 可选以兼容仍在运行的旧 app-server；新 CLI 始终返回结构化结束原因。
    finishReason: z.string().optional(),
    usage: z
      .object({
        inputTokens: z.number().nonnegative().optional(),
        outputTokens: z.number().nonnegative().optional(),
        totalTokens: z.number().nonnegative().optional(),
        cacheReadTokens: z.number().nonnegative().optional(),
        cacheWriteTokens: z.number().nonnegative().optional(),
        reasoningTokens: z.number().nonnegative().optional(),
        serverToolUse: z
          .object({
            webSearchRequests: z.number().nonnegative().optional(),
            webFetchRequests: z.number().nonnegative().optional(),
          })
          .strict()
          .optional(),
      })
      .strict()
      .optional(),
  })
  .strict();
export type TCodeWorkspaceGenerateTextParams = z.infer<
  typeof tcodeWorkspaceGenerateTextParamsSchema
>;
export type TCodeWorkspaceModelMessage = z.infer<typeof tcodeWorkspaceModelMessageSchema>;
export type TCodeWorkspaceModelTool = z.infer<typeof tcodeWorkspaceModelToolSchema>;
export type TCodeWorkspaceGenerateTextResult = z.infer<
  typeof tcodeWorkspaceGenerateTextResultSchema
>;
export const tcodeWorkspaceCancelGenerateTextParamsSchema = z
  .object({ operationId: nonEmptyString })
  .strict();
export const tcodeWorkspaceCancelGenerateTextResultSchema = z
  .object({ operationId: nonEmptyString, cancelled: z.boolean() })
  .strict();
export type TCodeWorkspaceCancelGenerateTextResult = z.infer<
  typeof tcodeWorkspaceCancelGenerateTextResultSchema
>;

export const tcodeProviderTestModelConnectivityParamsSchema = z
  .object({
    workspace: tcodeWorkspaceRefSchema,
    selection: modelSelectionSchema,
  })
  .strict();
export const tcodeProviderTestModelConnectivityResultSchema = z
  .object({ success: z.literal(true) })
  .strict();
export type TCodeProviderTestModelConnectivityParams = z.infer<
  typeof tcodeProviderTestModelConnectivityParamsSchema
>;
export type TCodeProviderTestModelConnectivityResult = z.infer<
  typeof tcodeProviderTestModelConnectivityResultSchema
>;

export const tcodeProviderUpdateAccountConfigParamsSchema = z
  .object({
    revision: nonEmptyString,
    basedOnTCodeBuiltinRevision: nonEmptyString,
    // Provider Config 的字段校验由 @tcode/provider 负责；协议层只约束可传输信封。
    providers: z.record(z.string(), z.unknown()),
    // 账号状态与 Overlay 必须一起传递，否则 Worker 会丢失非当前套餐的执行门禁。
    states: z.record(
      z.string(),
      z
        .object({
          availability: z.enum(["available", "pending", "unavailable", "unknown"]),
          entitled: z.boolean(),
          unavailableReason: accountProviderUnavailableReasonSchema.optional(),
          current: z.boolean().optional(),
          connectionKey: z.string().optional(),
          effectiveAt: z.number().finite().optional(),
        })
        .strict(),
    ),
  })
  .strict();
export const tcodeProviderUpdateAccountConfigResultSchema = z
  .object({
    // 收到账号结果不代表配套 Built-in 已到达；应用版本只能读取 Registry 快照。
    receivedRevision: nonEmptyString,
    providerCount: z.number().int().nonnegative(),
    status: z.enum(["received", "unchanged"]),
  })
  .strict();
export type TCodeProviderUpdateAccountConfigResult = z.infer<
  typeof tcodeProviderUpdateAccountConfigResultSchema
>;
export const tcodeInteractionPreferencesSchema = z
  .object({
    askUserQuestionAutoResolutionEnabled: z.boolean(),
  })
  .strict();
export type TCodeInteractionPreferences = z.infer<typeof tcodeInteractionPreferencesSchema>;

export const tcodeWorkspaceUpdateInteractionPreferencesParamsSchema = z
  .object({
    workspace: tcodeWorkspaceRefSchema,
    preferences: tcodeInteractionPreferencesSchema,
  })
  .strict();
export type TCodeWorkspaceUpdateInteractionPreferencesParams = z.infer<
  typeof tcodeWorkspaceUpdateInteractionPreferencesParamsSchema
>;

export const tcodeWorkspaceUpdateInteractionPreferencesResultSchema = z
  .object({
    workspace: tcodeWorkspaceRefSchema,
    askUserQuestionAutoResolutionEnabled: z.boolean(),
    snoozedInteractionCount: z.number().int().nonnegative(),
  })
  .strict();
export type TCodeWorkspaceUpdateInteractionPreferencesResult = z.infer<
  typeof tcodeWorkspaceUpdateInteractionPreferencesResultSchema
>;

export const tcodeModelIoPreferencesSchema = z
  .object({
    fullRetentionEnabled: z.boolean(),
  })
  .strict();
export type TCodeModelIoPreferences = z.infer<typeof tcodeModelIoPreferencesSchema>;

export const tcodeWorkspaceUpdateModelIoPreferencesParamsSchema = z
  .object({
    workspace: tcodeWorkspaceRefSchema,
    preferences: tcodeModelIoPreferencesSchema,
  })
  .strict();
export type TCodeWorkspaceUpdateModelIoPreferencesParams = z.infer<
  typeof tcodeWorkspaceUpdateModelIoPreferencesParamsSchema
>;

export const tcodeWorkspaceUpdateModelIoPreferencesResultSchema = z
  .object({
    workspace: tcodeWorkspaceRefSchema,
    fullRetentionEnabled: z.boolean(),
    updatedSessionCount: z.number().int().nonnegative(),
  })
  .strict();
export type TCodeWorkspaceUpdateModelIoPreferencesResult = z.infer<
  typeof tcodeWorkspaceUpdateModelIoPreferencesResultSchema
>;

export const tcodeWorkspaceUpdateOffPeakToolPolicyParamsSchema = z
  .object({
    workspace: tcodeWorkspaceRefSchema,
    enabled: z.boolean(),
  })
  .strict();
export type TCodeWorkspaceUpdateOffPeakToolPolicyParams = z.infer<
  typeof tcodeWorkspaceUpdateOffPeakToolPolicyParamsSchema
>;

export const tcodeWorkspaceUpdateOffPeakToolPolicyResultSchema = z
  .object({
    workspace: tcodeWorkspaceRefSchema,
    enabled: z.boolean(),
  })
  .strict();
export type TCodeWorkspaceUpdateOffPeakToolPolicyResult = z.infer<
  typeof tcodeWorkspaceUpdateOffPeakToolPolicyResultSchema
>;

// 动态工作流灰度门禁：workspace 级事实，
// 与 Off-Peak 同一套 host→CLI 同步模式；旧 CLI method-not-found → host 降级忽略。
export const tcodeWorkspaceUpdateDynamicWorkflowPolicyParamsSchema = z
  .object({
    workspace: tcodeWorkspaceRefSchema,
    enabled: z.boolean(),
    mode: tcodeDynamicWorkflowModeSchema.optional(),
  })
  .strict();
export type TCodeWorkspaceUpdateDynamicWorkflowPolicyParams = z.infer<
  typeof tcodeWorkspaceUpdateDynamicWorkflowPolicyParamsSchema
>;

export const tcodeWorkspaceUpdateDynamicWorkflowPolicyResultSchema = z
  .object({
    workspace: tcodeWorkspaceRefSchema,
    enabled: z.boolean(),
  })
  .strict();
export type TCodeWorkspaceUpdateDynamicWorkflowPolicyResult = z.infer<
  typeof tcodeWorkspaceUpdateDynamicWorkflowPolicyResultSchema
>;

export const tcodePermissionRequestParamsSchema = z
  .object({
    requestId: nonEmptyString,
    sessionId: nonEmptyString,
    turnId: nonEmptyString.optional(),
    toolCallId: nonEmptyString,
    toolName: nonEmptyString,
    reason: z.string(),
    riskLevel: z.enum(["low", "medium", "high", "critical"]),
    input: z.unknown(),
    origin: tcodeInteractionRequestOriginSchema.optional(),
    options: z.array(tcodePermissionOptionSchema).min(1),
  })
  .strict();
export type TCodePermissionRequestParams = z.infer<typeof tcodePermissionRequestParamsSchema>;

/** Agent 请求 app 枚举当前 workspace/session 可达且已完成握手的 browser backend。 */
export const tcodeBrowserListParamsSchema = z
  .object({
    requestId: nonEmptyString,
    sessionId: nonEmptyString,
    turnId: nonEmptyString.optional(),
    workspaceKey: nonEmptyString,
    workspacePath: nonEmptyString,
    workspaceIdentity: nonEmptyString.optional(),
    remoteSessionId: nonEmptyString.optional(),
    clientMode: browserClientModeSchema,
    sessionContext: browserSessionContextKindSchema,
  })
  .strict();
export type TCodeBrowserListParams = z.infer<typeof tcodeBrowserListParamsSchema>;

export const tcodeBrowserListResultSchema = browserBackendListResultSchema;
export type TCodeBrowserListResult = z.infer<typeof tcodeBrowserListResultSchema>;

/** Agent 把一条 browser-use 命令发送给 app 执行。 */
export const tcodeBrowserExecuteParamsSchema = z
  .object({
    controlScopeId: nonEmptyString.optional(),
    requestId: nonEmptyString,
    sessionId: nonEmptyString,
    turnId: nonEmptyString.optional(),
    browserId: nonEmptyString.optional(),
    browserGeneration: z.number().int().nonnegative().optional(),
    workspaceKey: nonEmptyString.optional(),
    workspacePath: nonEmptyString.optional(),
    workspaceIdentity: nonEmptyString.optional(),
    remoteSessionId: nonEmptyString.optional(),
    clientMode: browserClientModeSchema.optional(),
    sessionContext: browserSessionContextKindSchema.optional(),
    command: browserCommandSchema,
  })
  .strict();
export type TCodeBrowserExecuteParams = z.infer<typeof tcodeBrowserExecuteParamsSchema>;

// browser command result 是 app/agent 的同源协议结果；其中 duplicate_request_id 用于在真正维护
// pending/running 生命周期的边界拒绝 correlation key 冲突，不能依赖上游 UUID 概率保证。
export const tcodeBrowserExecuteResultSchema = browserCommandResultSchema;
export type TCodeBrowserExecuteResult = z.infer<typeof tcodeBrowserExecuteResultSchema>;

export const tcodeUserInputOptionSchema = z
  .object({
    value: nonEmptyString,
    label: nonEmptyString,
    description: z.string().optional(),
    preview: z.string().optional(),
  })
  .strict();
export const tcodeUserInputQuestionSchema = z
  .object({
    question: nonEmptyString,
    header: nonEmptyString,
    options: z.array(tcodeUserInputOptionSchema).min(1),
    multiSelect: z.boolean().optional(),
  })
  .strict();
export type TCodeUserInputQuestion = z.infer<typeof tcodeUserInputQuestionSchema>;

export const tcodeUserInputRequestParamsSchema = z
  .object({
    requestId: nonEmptyString,
    sessionId: nonEmptyString,
    turnId: nonEmptyString.optional(),
    toolCallId: nonEmptyString.optional(),
    toolName: nonEmptyString.optional(),
    prompt: z.string().optional(),
    questions: z.array(tcodeUserInputQuestionSchema).min(1).optional(),
    input: z.unknown().optional(),
    origin: tcodeInteractionRequestOriginSchema.optional(),
    schema: z.unknown().optional(),
  })
  .strict();
export type TCodeUserInputRequestParams = z.infer<typeof tcodeUserInputRequestParamsSchema>;

export const tcodeUserInputResponseSchema = z
  .object({
    action: z.enum(["accept", "decline", "cancel"]),
    content: jsonObjectSchema.optional(),
    reason: z.string().optional(),
  })
  .strict();
export type TCodeUserInputResponse = z.infer<typeof tcodeUserInputResponseSchema>;

export const tcodeProviderRuntimeHeadersRequestReasonSchema = z.enum(["model-request"]);
export const tcodeProviderRuntimeHeadersRequestParamsSchema = z
  .object({
    requestId: nonEmptyString,
    sessionId: nonEmptyString,
    turnId: nonEmptyString.optional(),
    workspace: tcodeWorkspaceRefSchema,
    modelSelection: modelSelectionSchema,
    providerId: nonEmptyString,
    accountAccess: tcodeProviderAccountAccessSchema.optional(),
    reason: tcodeProviderRuntimeHeadersRequestReasonSchema,
  })
  .strict();
export type TCodeProviderRuntimeHeadersRequestParams = z.infer<
  typeof tcodeProviderRuntimeHeadersRequestParamsSchema
>;

/** 请求取消只作用于同 workspace/session 的这一轮凭据刷新。 */
export const tcodeProviderRuntimeHeadersCancelledSchema = z
  .object({
    requestId: nonEmptyString,
    sessionId: nonEmptyString,
    workspace: tcodeWorkspaceRefSchema,
  })
  .strict();
export type TCodeProviderRuntimeHeadersCancelled = z.infer<
  typeof tcodeProviderRuntimeHeadersCancelledSchema
>;

// 标准 JSON-RPC error 保留旧版 schema 兼容，不向严格校验的 response 增加字段。
export const TCODE_PROVIDER_CONFIG_NETWORK_ERROR = -32032;

export const tcodeProviderRuntimeHeadersErrorCode = {
  configNetwork: "request_verification_config_network",
  configInvalid: "request_verification_config_invalid",
} as const;

export const tcodeProviderRuntimeHeadersResponseSchema = z.discriminatedUnion("headersApplied", [
  z
    .object({
      headersApplied: z.literal(true),
      // 合并重接：成功必须携带当前请求的鉴权材料，不依赖旧 Registry 已被写入。
      requestAuth: z
        .object({
          apiKey: nonEmptyString.optional(),
          headers: z.record(nonEmptyString, nonEmptyString).optional(),
        })
        .strict(),
      errorMessage: nonEmptyString.optional(),
    })
    .strict(),
  z
    .object({
      headersApplied: z.literal(false),
      errorMessage: nonEmptyString.optional(),
    })
    .strict(),
]);
export type TCodeProviderRuntimeHeadersResponse = z.infer<
  typeof tcodeProviderRuntimeHeadersResponseSchema
>;

// ── 官方 Server MCP 鉴权──
// Agent 进程不是用户身份权威：它把 (pluginId, mcpKey, targetOrigin) 报给 host，由 host
// 解析当前 Coding Plan 凭证并回传本次请求的身份头。请求侧不含任何秘密。
// 与 interaction/requestProviderRuntimeHeaders 同类：Agent 发起、host 自动响应、零 UI。
export const tcodeOfficialMcpAuthHeadersRequestParamsSchema = z
  .object({
    requestId: nonEmptyString,
    workspace: tcodeWorkspaceRefSchema,
    pluginId: nonEmptyString,
    mcpKey: nonEmptyString,
    targetOrigin: nonEmptyString,
  })
  .strict();
export type TCodeOfficialMcpAuthHeadersRequestParams = z.infer<
  typeof tcodeOfficialMcpAuthHeadersRequestParamsSchema
>;

/**
 * 失败原因必须可枚举，避免调用方按文本分流；因此响应不含 errorMessage。
 *
 * `official_mcp_origin_untrusted` 是 host 侧二次校验的拒绝原因：`targetOrigin` 不等于当前
 * TCode API origin。判定只看 origin，`pluginId` / `mcpKey` 仅用于日志归属。与"未登录/无凭据"
 * 分开，才能在排查时区分"被拒绝"和"没身份"。
 */
export const tcodeOfficialMcpAuthFailureReasonSchema = z.enum(
  OFFICIAL_MCP_AUTH_PORT_FAILURE_REASONS,
);

export const tcodeOfficialMcpAuthHeadersResponseSchema = z.discriminatedUnion("ok", [
  z
    .object({
      ok: z.literal(true),
      headers: z.record(z.string(), z.string()),
    })
    .strict(),
  z
    .object({
      ok: z.literal(false),
      reason: tcodeOfficialMcpAuthFailureReasonSchema,
    })
    .strict(),
]);
export type TCodeOfficialMcpAuthHeadersResponse = z.infer<
  typeof tcodeOfficialMcpAuthHeadersResponseSchema
>;

// ── Plugin management (list + enable/disable) ──
// 镜像 @tcode/contracts 的 PluginMetadata, 仅保留 UI 需要的可序列化字段。
export const tcodePluginOptionValueSchema = z.union([z.string(), z.number(), z.boolean()]);
export type TCodePluginOptionValue = z.infer<typeof tcodePluginOptionValueSchema>;
export const tcodePluginScopeSchema = z.enum(["user", "workspace"]);
export type TCodePluginScope = z.infer<typeof tcodePluginScopeSchema>;
export const tcodePluginHookDetailSchema = z
  .object({
    event: nonEmptyString,
    matcher: z.string().optional(),
    type: z.enum(["command", "process"]),
    command: nonEmptyString,
    args: z.array(z.string()).optional(),
    async: z.boolean().optional(),
    shell: z.union([z.literal(true), z.string()]).optional(),
    timeout: z.number().positive().optional(),
    timeoutMs: z.number().int().positive().optional(),
    statusMessage: z.string().optional(),
    sourcePath: z.string(),
    runnable: z.boolean(),
  })
  .strict();
export const tcodePluginUserConfigOptionSchema = z
  .object({
    default: tcodePluginOptionValueSchema.optional(),
    description: z.string().optional(),
    required: z.boolean().optional(),
    sensitive: z.boolean().optional(),
    title: z.string().optional(),
    type: z.enum(["string", "number", "boolean", "directory", "file"]).optional(),
  })
  .strict();
export type TCodePluginUserConfigOption = z.infer<typeof tcodePluginUserConfigOptionSchema>;

// 组件类型与详情弹窗/市场详情共用的分组顺序保持一致：agent / command / skill / hook / mcp。
// 注意：这三个 schema 必须定义在 tcodePluginInfoSchema 之前，因为后者（.strict()）的 components 字段引用了它们。
export const tcodePluginComponentKindSchema = z.enum(["agent", "command", "skill", "hook", "mcp"]);
export type TCodePluginComponentKind = z.infer<typeof tcodePluginComponentKindSchema>;

export const tcodePluginComponentItemSchema = z
  .object({
    name: nonEmptyString,
    // 描述来自组件 frontmatter（SKILL.md / command / agent）或 manifest；缺失时省略，不伪造。
    description: z.string().optional(),
  })
  .strict();
export const tcodePluginComponentGroupSchema = z
  .object({
    kind: tcodePluginComponentKindSchema,
    items: z.array(tcodePluginComponentItemSchema),
  })
  .strict();
export type TCodePluginComponentGroup = z.infer<typeof tcodePluginComponentGroupSchema>;

export const tcodePluginUiSurfaceSchema = z
  .object({
    pluginId: nonEmptyString,
    pluginName: nonEmptyString,
    id: nonEmptyString.max(128),
    title: z.union([nonEmptyString, z.record(z.string(), z.string())]),
    icon: z.string().optional(),
    // 运行时 namespaced server 名（plugin:<name>:<server>），可直接用于 mcp/uiReadResource。
    server: nonEmptyString,
    resourceUri: nonEmptyString.max(2048),
    availability: z.literal("session"),
  })
  .strict();
export type TCodePluginUiSurface = z.infer<typeof tcodePluginUiSurfaceSchema>;

/**
 * 项目 `plugins.dirs` 声明的目录插件的信任状态（docs/plugins/workspace-plugin-dir-trust.md）。
 * pending 时插件强制停用；trusted 表示本机用户域记录命中当前声明摘要。
 */
export const tcodePluginWorkspaceTrustSchema = z
  .object({
    state: z.enum(["pending", "trusted"]),
    // 插件根相对工作区目录的路径（`/` 分隔），也是信任命令的定位键。
    pluginRoot: nonEmptyString,
    declarationDigest: z.string().regex(/^[a-f0-9]{64}$/u),
  })
  .strict();
export type TCodePluginWorkspaceTrust = z.infer<typeof tcodePluginWorkspaceTrustSchema>;

export const tcodePluginInfoSchema = z
  .object({
    id: nonEmptyString,
    name: nonEmptyString,
    description: z.string().optional(),
    version: z.string().optional(),
    enabled: z.boolean(),
    source: nonEmptyString,
    marketplace: nonEmptyString,
    // manifest（plugin.json）的作者/主页回退字段；商店 listing 缺失时详情页信息区用它兜底。
    author: z.string().optional(),
    authorUrl: z.string().optional(),
    homepage: z.string().optional(),
    skillCount: z.number().int().nonnegative().optional(),
    skillRootCount: z.number().int().nonnegative(),
    commandRootCount: z.number().int().nonnegative(),
    // 权威组件清单（名称 + 可选描述），由 CLI 对插件根目录枚举得出，与启用态无关。
    // 详情 UI 直接展示，取代旧的「数量取协议、名称靠 UI 侧 join」脆弱方案。optional 兼容旧 payload。
    components: z.array(tcodePluginComponentGroupSchema).optional(),
    declaredMcpServerNames: z.array(z.string()).optional(),
    hostMcpServerNames: z.array(z.string()).optional(),
    mcpServerNames: z.array(z.string()),
    hookDetails: z.array(tcodePluginHookDetailSchema).optional(),
    rootPath: z.string(),
    // 插件的持久数据目录（CLI 的 PluginMetadata.dataPath，与 ${TCODE_PLUGIN_DATA} 同值）。
    // 扩展的 ctx.extension.dataPath 只取它，App 不自己拼路径；旧 CLI 不报告时缺省。
    dataPath: z.string().optional(),
    userConfig: z.record(z.string(), tcodePluginUserConfigOptionSchema).optional(),
    configuredOptions: z.record(z.string(), tcodePluginOptionValueSchema).optional(),
    // 缺省表示 package 可用；missing 用于保留已声明但目标 Host 尚未物化的配置行。
    packageStatus: z.literal("missing").optional(),
    rootSource: tcodePluginScopeSchema.optional(),
    enabledSource: tcodePluginScopeSchema.optional(),
    optionSources: z.record(z.string(), tcodePluginScopeSchema).optional(),
    workspaceTrust: tcodePluginWorkspaceTrustSchema.optional(),
  })
  .strict();
export type TCodePluginInfo = z.infer<typeof tcodePluginInfoSchema>;

export const tcodePluginDiagnosticSchema = z
  .object({
    code: z.string(),
    message: z.string(),
    severity: z.enum(["warning", "error"]).optional(),
    pluginId: z.string().optional(),
  })
  .strict();
export type TCodePluginDiagnostic = z.infer<typeof tcodePluginDiagnosticSchema>;

export const tcodePluginsListParamsSchema = z
  .object({
    workspace: tcodeWorkspaceRefSchema,
    configScope: tcodePluginScopeSchema.optional(),
  })
  .strict();
export const tcodePluginsListResultSchema = z
  .object({
    plugins: z.array(tcodePluginInfoSchema),
    diagnostics: z.array(tcodePluginDiagnosticSchema),
  })
  .strict();
export type TCodePluginsListResult = z.infer<typeof tcodePluginsListResultSchema>;

export const tcodePluginsListUiSurfacesParamsSchema = z
  .object({ workspace: tcodeWorkspaceRefSchema, includeDisabled: z.boolean().optional() })
  .strict();

export type TCodePluginsListUiSurfacesParams = z.infer<
  typeof tcodePluginsListUiSurfacesParamsSchema
>;

export const tcodePluginsListUiSurfacesResultSchema = z
  .object({ surfaces: z.array(tcodePluginUiSurfaceSchema) })
  .strict();

export type TCodePluginsListUiSurfacesResult = z.infer<
  typeof tcodePluginsListUiSurfacesResultSchema
>;

// ── Plugin 对话引用 catalog──
// Session-scoped 只读投影：带 sessionId → 该 Session 创建时冻结的身份 catalog；
// 不带 → workspace 当前 catalog（新建草稿 Picker）。身份与能力字段保持
// identifiers-only，不携带 rootPath/配置等；可选 icon/displayName(I18n)/description(I18n)
// 仅供 UI 展示与 Picker 搜索，不参与身份、权限或 runtime reminder。
export const tcodePluginReferenceCatalogEntrySchema = z
  .object({
    // 仅 referenceCatalogWithCategory 返回；旧入口保持原结构。
    category: nonEmptyString.optional(),
    pluginId: nonEmptyString,
    name: nonEmptyString,
    marketplace: nonEmptyString,
    icon: z.string().optional(),
    // 商店 listing 的 display-only 本地化显示名投影（沿 icon 先例）：让 Picker 能按
    // 中文显示名搜索/展示；locale 解析复用 shared 的 plugin-display-name helper。
    displayName: z.string().optional(),
    displayNameI18n: z.record(z.string(), z.string()).optional(),
    // 仅供 Picker 展示，不进入能力身份或 model-only reminder。
    description: z.string().optional(),
    descriptionI18n: z.record(z.string(), z.string()).optional(),
    enabled: z.boolean(),
    // 非空 = 与其他 enabled Plugin 共享 manifest name 的 V1 fail closed 冲突：
    // Picker 禁选并展示原因，runtime 解析按 ambiguous 跳过。
    conflictingPluginIds: z.array(nonEmptyString),
    skillQualifiedNames: z.array(nonEmptyString),
    mcpServerNames: z.array(nonEmptyString),
    // 旧 Host 不投影该字段时按空数组兼容；只有新 Agent 会把它用于 reminder live 交集。
    subagentNames: z.array(nonEmptyString).default([]),
  })
  .strict();
export type TCodePluginReferenceCatalogEntry = z.infer<
  typeof tcodePluginReferenceCatalogEntrySchema
>;

export const tcodePluginsReferenceCatalogParamsSchema = z
  .object({
    workspace: tcodeWorkspaceRefSchema,
    // 已有 Session 的 Picker 必须带 sessionId 才能拿到 session-owned catalog；
    // session 不存在时按协议错误 fail closed，禁止静默回退 workspace authority。
    sessionId: nonEmptyString.optional(),
  })
  .strict();
export type TCodePluginsReferenceCatalogParams = z.infer<
  typeof tcodePluginsReferenceCatalogParamsSchema
>;
export const tcodePluginsReferenceCatalogResultSchema = z
  .object({
    authority: z.enum(["session", "workspace"]),
    plugins: z.array(tcodePluginReferenceCatalogEntrySchema),
  })
  .strict();
export type TCodePluginsReferenceCatalogResult = z.infer<
  typeof tcodePluginsReferenceCatalogResultSchema
>;

// ── Skill 对话引用 catalog──
// 新草稿读取 workspace 当前目录；已有 Session 读取 AgentRuntime 首次 context
// 初始化时冻结的发现结果。该协议只承载 Composer 的只读引用投影，不替代 Settings
// 的 Skill 管理接口，也不持久化 runtime 快照。
export const tcodeSkillReferenceCatalogEntrySchema = z
  .object({
    id: nonEmptyString,
    name: nonEmptyString,
    description: z.string(),
    path: nonEmptyString,
    scope: z.enum(["workspace", "user", "plugin"]),
    enabled: z.literal(true),
    pluginName: nonEmptyString.optional(),
  })
  .strict();
export type TCodeSkillReferenceCatalogEntry = z.infer<typeof tcodeSkillReferenceCatalogEntrySchema>;

export const tcodeSkillsReferenceCatalogParamsSchema = z
  .object({
    workspace: tcodeWorkspaceRefSchema,
    // 带 sessionId 时必须命中该进程内的 resident Session；未知 Session fail closed，
    // 禁止回退到 workspace 当前目录而把新 Skill 泄漏进旧对话。
    sessionId: nonEmptyString.optional(),
  })
  .strict();
export type TCodeSkillsReferenceCatalogParams = z.infer<
  typeof tcodeSkillsReferenceCatalogParamsSchema
>;
export const tcodeSkillsReferenceCatalogResultSchema = z
  .object({
    authority: z.enum(["session", "workspace"]),
    skills: z.array(tcodeSkillReferenceCatalogEntrySchema),
  })
  .strict();
export type TCodeSkillsReferenceCatalogResult = z.infer<
  typeof tcodeSkillsReferenceCatalogResultSchema
>;

// ── 已保存工作流的 GUI 中枢──
// workspace 级、无会话的五个方法，照 skills/referenceCatalog 的先例：每次调用现扫
// `<cwd>/.tcode/workflows/`（挂载时快照会漏掉手改的文件）。形状与 @tcode/contracts 的
// saved-workflow.ts 逐字对齐——依赖方向是 contracts → shared，所以这里结构化地再声明一遍，
// 而不是 import；两边的 strict 形状由 bootstrap 侧的协议测试互相钉住。
export const tcodeSavedWorkflowArgTypeSchema = z.enum(["string", "number", "boolean", "json"]);
export type TCodeSavedWorkflowArgType = z.infer<typeof tcodeSavedWorkflowArgTypeSchema>;
export const tcodeSavedWorkflowArgDeclarationSchema = z
  .object({
    type: tcodeSavedWorkflowArgTypeSchema,
    description: z.string().optional(),
    required: z.boolean().optional(),
    default: z.unknown().optional(),
  })
  .strict();
export type TCodeSavedWorkflowArgDeclaration = z.infer<
  typeof tcodeSavedWorkflowArgDeclarationSchema
>;
export const tcodeSavedWorkflowArgsDeclarationSchema = z.record(
  z.string(),
  tcodeSavedWorkflowArgDeclarationSchema,
);
export type TCodeSavedWorkflowArgsDeclaration = z.infer<
  typeof tcodeSavedWorkflowArgsDeclarationSchema
>;
export const tcodeSavedWorkflowMetaSchema = z
  .object({
    description: nonEmptyString,
    whenToUse: nonEmptyString.optional(),
    args: tcodeSavedWorkflowArgsDeclarationSchema.optional(),
  })
  .strict();
export type TCodeSavedWorkflowMeta = z.infer<typeof tcodeSavedWorkflowMetaSchema>;
// 作用域两档：项目档落 `<cwd>/.tcode/workflows/`、全局档落 agent 机器的 `~/.tcode/workflows/`。作用域由文件所在目录推得，frontmatter 不存 scope。
export const tcodeSavedWorkflowScopeSchema = z.enum(["project", "global"]);
export type TCodeSavedWorkflowScope = z.infer<typeof tcodeSavedWorkflowScopeSchema>;
export const tcodeSavedWorkflowEntrySchema = z
  .object({
    name: nonEmptyString,
    description: z.string(),
    whenToUse: z.string().optional(),
    args: tcodeSavedWorkflowArgsDeclarationSchema.optional(),
    scope: tcodeSavedWorkflowScopeSchema,
    path: nonEmptyString,
  })
  .strict();
export type TCodeSavedWorkflowEntry = z.infer<typeof tcodeSavedWorkflowEntrySchema>;
export const tcodeSavedWorkflowInvalidEntrySchema = z
  .object({ path: nonEmptyString, reason: nonEmptyString })
  .strict();
export type TCodeSavedWorkflowInvalidEntry = z.infer<typeof tcodeSavedWorkflowInvalidEntrySchema>;
/** 名字非法 / 未找到 / frontmatter 坏 / 读错——与 core store 的 resolve 失败四态逐字对应。 */
export const tcodeSavedWorkflowFailureReasonSchema = z.enum([
  "invalid_name",
  "not_found",
  "parse_error",
  "read_error",
]);
export type TCodeSavedWorkflowFailureReason = z.infer<typeof tcodeSavedWorkflowFailureReasonSchema>;
const tcodeSavedWorkflowFailureSchema = z
  .object({
    ok: z.literal(false),
    reason: tcodeSavedWorkflowFailureReasonSchema,
    detail: z.string().optional(),
  })
  .strict();

export const tcodeWorkflowsListParamsSchema = z
  .object({
    workspace: tcodeWorkspaceRefSchema,
    // 缺省即 `project`（本项目档）。给 `global` 时改扫本机 `~/.tcode/workflows/`；此时 `workspace`
    // 仍必填，但只是**载体运行时**——协议处理器对全局档不读它的路径。
    scope: tcodeSavedWorkflowScopeSchema.optional(),
  })
  .strict();
export type TCodeWorkflowsListParams = z.infer<typeof tcodeWorkflowsListParamsSchema>;
export const tcodeWorkflowsListResultSchema = z
  .object({
    workflows: z.array(tcodeSavedWorkflowEntrySchema),
    invalid: z.array(tcodeSavedWorkflowInvalidEntrySchema),
    // 扫过的目录（本地绝对路径），即使目录还不存在也回：GUI 的文件监听靠它 watch。
    dir: nonEmptyString,
  })
  .strict();
export type TCodeWorkflowsListResult = z.infer<typeof tcodeWorkflowsListResultSchema>;

export const tcodeWorkflowsGetParamsSchema = z
  .object({
    workspace: tcodeWorkspaceRefSchema,
    name: nonEmptyString,
    // 缺省 `project`；`global` 时只查本机全局根。`workspace` 语义同 list（全局档只当载体）。
    scope: tcodeSavedWorkflowScopeSchema.optional(),
  })
  .strict();
export type TCodeWorkflowsGetParams = z.infer<typeof tcodeWorkflowsGetParamsSchema>;
export const tcodeWorkflowsGetResultSchema = z.union([
  z
    .object({
      ok: z.literal(true),
      name: nonEmptyString,
      path: nonEmptyString,
      scope: tcodeSavedWorkflowScopeSchema,
      meta: tcodeSavedWorkflowMetaSchema,
      /** 脚本本体（frontmatter 之后逐字节），即被类型检查与执行的那一份。 */
      script: z.string(),
    })
    .strict(),
  tcodeSavedWorkflowFailureSchema,
]);
export type TCodeWorkflowsGetResult = z.infer<typeof tcodeWorkflowsGetResultSchema>;

export const tcodeWorkflowsUpdateMetaParamsSchema = z
  .object({
    workspace: tcodeWorkspaceRefSchema,
    name: nonEmptyString,
    meta: tcodeSavedWorkflowMetaSchema,
    // 缺省 `project`；`global` 时只写本机全局根那一份。`workspace` 语义同 list。
    scope: tcodeSavedWorkflowScopeSchema.optional(),
  })
  .strict();
export type TCodeWorkflowsUpdateMetaParams = z.infer<typeof tcodeWorkflowsUpdateMetaParamsSchema>;
export const tcodeWorkflowsUpdateMetaResultSchema = z.union([
  z.object({ ok: z.literal(true), path: nonEmptyString }).strict(),
  tcodeSavedWorkflowFailureSchema,
]);
export type TCodeWorkflowsUpdateMetaResult = z.infer<typeof tcodeWorkflowsUpdateMetaResultSchema>;

export const tcodeWorkflowsDeleteParamsSchema = z
  .object({
    workspace: tcodeWorkspaceRefSchema,
    name: nonEmptyString,
    // 缺省 `project`；`global` 时按 scope 选根删除（不再写死 roots[0]）。`workspace` 语义同 list。
    scope: tcodeSavedWorkflowScopeSchema.optional(),
  })
  .strict();
export type TCodeWorkflowsDeleteParams = z.infer<typeof tcodeWorkflowsDeleteParamsSchema>;
export const tcodeWorkflowsDeleteResultSchema = z.union([
  z.object({ ok: z.literal(true), path: nonEmptyString }).strict(),
  tcodeSavedWorkflowFailureSchema,
]);
export type TCodeWorkflowsDeleteResult = z.infer<typeof tcodeWorkflowsDeleteResultSchema>;

export const TCODE_WORKFLOWS_RUNS_MAX_LIMIT = 50;
export const tcodeWorkflowsRunsParamsSchema = z
  .object({
    workspace: tcodeWorkspaceRefSchema,
    /** 只要这个名字的 run（`dwf_run.name` 字面等值）；缺省即本项目全部 run。 */
    name: nonEmptyString.optional(),
    limit: z.number().int().min(1).max(TCODE_WORKFLOWS_RUNS_MAX_LIMIT),
    // 缺省 `project`：只查 `dwf_run.cwd === workspacePath` 的 run。`global` 时**不**按 cwd 过滤，
    // 跨所有项目取该名字的运行历史（全局工作流在任何项目里跑，历史因此跨 cwd）；结果行带 `cwd`
    // 供 GUI 标项目。`workspace` 语义同 list（全局档只当载体）。
    scope: tcodeSavedWorkflowScopeSchema.optional(),
  })
  .strict();
export type TCodeWorkflowsRunsParams = z.infer<typeof tcodeWorkflowsRunsParamsSchema>;
// 三终态词汇：errored = 脚本之错，stopped = 被停下（可恢复）。
export const tcodeSavedWorkflowRunStatusSchema = z.enum([
  "pending",
  "running",
  "completed",
  "errored",
  "stopped",
]);
export type TCodeSavedWorkflowRunStatus = z.infer<typeof tcodeSavedWorkflowRunStatusSchema>;
export const tcodeSavedWorkflowRunStopReasonSchema = z.enum([
  "user",
  "model",
  "provider",
  "interrupted",
  "superseded",
]);
export const tcodeSavedWorkflowRunSchema = z
  .object({
    runId: nonEmptyString,
    name: z.string().optional(),
    status: tcodeSavedWorkflowRunStatusSchema,
    // `status === "stopped"` 才在场。
    stopReason: tcodeSavedWorkflowRunStopReasonSchema.optional(),
    createdAt: z.number(),
    updatedAt: z.number(),
    spentTokens: z.number(),
    /** 发起它的会话与 CreateWorkflow 工具调用：有这两个才能从中枢打开实例详情。老行可缺。 */
    parentSessionId: z.string().optional(),
    toolCallId: z.string().optional(),
    args: z.record(z.string(), z.unknown()).optional(),
    // 实际运行的项目目录（`dwf_run.cwd`）。全局档的 `workflows/runs` 跨 cwd 查询，GUI 用它给
    // 每行标项目；项目档变体里它恒等于 workspacePath，GUI 可忽略。老行可缺。
    cwd: z.string().optional(),
    // 这次运行发布的**用户面产物**：中枢的运行历史行在
    // 状态词之后画一串 kind chips，详情页头部的「最近产物」条取最近一次 completed run 的这一份。
    // ⚠ 术语：这里的 artifact 是脚本经 `artifact.*` 发布给用户看的产出，不是脚本的顶层返回值。
    // 只带 chip 画得下的字段（≤ 8 件，取最新版的元数据）；字节与条目经 v4 查询按需读。
    // optional，照上面 `cwd` 的先例：老 CLI 不发，少一个键是退化不是错误。
    artifacts: z
      .array(
        z
          .object({
            id: nonEmptyString,
            kind: z.enum(["file", "markdown", "chart", "table", "metrics", "board"]),
            title: z.string().optional(),
            version: z.number(),
            contentType: z.string().optional(),
          })
          .strict(),
      )
      .max(8)
      .optional(),
  })
  .strict();
export type TCodeSavedWorkflowRun = z.infer<typeof tcodeSavedWorkflowRunSchema>;
export const tcodeWorkflowsRunsResultSchema = z
  .object({
    runs: z.array(tcodeSavedWorkflowRunSchema),
    /** 为真时才在场：还有更多 run 没进这一页（多取一条判定，不是 length === limit）。 */
    truncated: z.literal(true).optional(),
  })
  .strict();
export type TCodeWorkflowsRunsResult = z.infer<typeof tcodeWorkflowsRunsResultSchema>;

// workflows/move：把本机全局根的同名文件搬到 `workspace` 项目根。**只此一向**：项目→全局不是搬文件而是模型的概括（「提升为
// 全局」在该项目开新会话、经 SaveWorkflow 另存），所以没有 `to` 参数。同机同用户，rename 优先、EXDEV
// 回落 copy+unlink；逐字节搬，不改内容（frontmatter 不存 scope）；`move` 不覆盖——目标已存在即拒绝
// （覆盖是 SaveWorkflow 经确认窗才有的动作，不变式 7）。`workspace` 既是载体运行时也是目标项目。
export const tcodeWorkflowsMoveParamsSchema = z
  .object({
    workspace: tcodeWorkspaceRefSchema,
    name: nonEmptyString,
  })
  .strict();
export type TCodeWorkflowsMoveParams = z.infer<typeof tcodeWorkflowsMoveParamsSchema>;
export const tcodeWorkflowsMoveResultSchema = z.union([
  z
    .object({
      ok: z.literal(true),
      /** 源落点路径（全局根，搬走前）。 */
      from: nonEmptyString,
      /** 目标落点路径（项目根，搬到处）。 */
      to: nonEmptyString,
    })
    .strict(),
  z
    .object({
      ok: z.literal(false),
      // target_exists：目标档已有同名（move 不覆盖）；not_found：源档没有这个名字；
      // read_error / write_error：搬运时的 I/O 失败；invalid_name：名字先验没过。
      reason: z.enum(["invalid_name", "not_found", "target_exists", "read_error", "write_error"]),
      path: z.string().optional(),
      detail: z.string().optional(),
    })
    .strict(),
]);
export type TCodeWorkflowsMoveResult = z.infer<typeof tcodeWorkflowsMoveResultSchema>;

// ── 从一次 run 保存工作流（docs/dynamic-workflow/transcript-and-notifications.md「Saving the
// run, and running it again」）──
// 完成卡的「直接保存」走这条：**不收脚本，只收 runId**——要写的那份正文是这次 run 实际执行的
// 脚本，agent 从 journal 记录（`scriptText`）里读。脚本不经 GUI 走一圈有两个后果值得写下来：
// 修订过的 run 存下的是**结算它的**那一份，而工具行入参被快照裁成预览的老对话也照样存得出
// 同样的字节。名字合法性、覆盖、遮蔽与类型检查全部复用 SaveWorkflow 的同一套实现（不变式 3）。
/** 另一档已有同名定义（遮蔽事实）；与 contracts 的 SavedWorkflowShadowing 逐字对齐。 */
export const tcodeSavedWorkflowShadowingSchema = z.enum(["hides_global", "hidden_by_project"]);

export type TCodeSavedWorkflowShadowing = z.infer<typeof tcodeSavedWorkflowShadowingSchema>;

export const tcodeWorkflowsSaveParamsSchema = z
  .object({
    // 两用：既是载体运行时，也是这次 run 的项目——journal 在它那里，项目根也在它那里。
    // 全局档同样带它（与 list/get 的「全局只当载体」不同）：脚本必须从这个 agent 的 journal 读。
    workspace: tcodeWorkspaceRefSchema,
    runId: nonEmptyString,
    name: nonEmptyString,
    meta: tcodeSavedWorkflowMetaSchema,
    // 缺省 `project`。
    scope: tcodeSavedWorkflowScopeSchema.optional(),
    // 只有 GUI 已经把覆盖警告摆给用户看过时才为 true；缺省即「目标已存在就拒绝」——
    // 覆盖是用户的决定，不是一次保存的副作用（与 `workflows/move` 不覆盖同一条纪律）。
    overwrite: z.boolean().optional(),
  })
  .strict();

export type TCodeWorkflowsSaveParams = z.infer<typeof tcodeWorkflowsSaveParamsSchema>;

export const tcodeWorkflowsSaveResultSchema = z.union([
  z
    .object({
      ok: z.literal(true),
      name: nonEmptyString,
      scope: tcodeSavedWorkflowScopeSchema,
      path: nonEmptyString,
      /** 写的那一刻重新判定，不回抄入参里的 `overwrite`（与 SaveWorkflow 的 `overwritten` 同源）。 */
      overwritten: z.boolean(),
      shadowing: tcodeSavedWorkflowShadowingSchema.optional(),
    })
    .strict(),
  z
    .object({
      ok: z.literal(false),
      // run_not_found：journal 里没有这条 run；script_missing：老记录没存脚本原文；
      // target_exists：目标已存在而调用方没说覆盖；compile_failed：类型检查没过，一个字节都没写。
      reason: z.enum([
        "invalid_name",
        "run_not_found",
        "script_missing",
        "target_exists",
        "compile_failed",
        "write_error",
      ]),
      path: z.string().optional(),
      detail: z.string().optional(),
    })
    .strict(),
]);

export type TCodeWorkflowsSaveResult = z.infer<typeof tcodeWorkflowsSaveResultSchema>;

// ── 一次 run 对应哪个已保存工作流 ──
// 完成卡的「已保存」芯片与「再次运行」都问这一个问题，而答案**推导得来、不记在卡上**：重开
// 会话、换一个窗口保存、在对话里保存，都走同一条判定。判定住在 agent 一侧，因为两份事实
// （run 的 journal 记录与磁盘上的定义）都在那里；返回解析好的 entry，用户后来删掉的那一份
// 因此会自动不再算数。
/** 转写自对话的候选：模型用 `SaveWorkflow` 存过、并在入参里认领了这次 run。 */
export const tcodeWorkflowsForRunCandidateSchema = z
  .object({ name: nonEmptyString, scope: tcodeSavedWorkflowScopeSchema.optional() })
  .strict();

export type TCodeWorkflowsForRunCandidate = z.infer<typeof tcodeWorkflowsForRunCandidateSchema>;

/** 候选上界：一次 run 在一段对话里被存过的次数远小于它。 */
export const TCODE_WORKFLOWS_FOR_RUN_MAX_CANDIDATES = 8;

export const tcodeWorkflowsForRunParamsSchema = z
  .object({
    workspace: tcodeWorkspaceRefSchema,
    runId: nonEmptyString,
    candidates: z
      .array(tcodeWorkflowsForRunCandidateSchema)
      .max(TCODE_WORKFLOWS_FOR_RUN_MAX_CANDIDATES)
      .optional(),
  })
  .strict();

export type TCodeWorkflowsForRunParams = z.infer<typeof tcodeWorkflowsForRunParamsSchema>;

export const tcodeWorkflowsForRunResultSchema = z
  .object({
    /** 命中的定义；缺席即这次 run 还没有对应的已保存工作流。 */
    entry: tcodeSavedWorkflowEntrySchema.optional(),
    /** 命中的是哪一条规则（诊断与测试用；UI 只看 entry 在不在）。 */
    match: z.enum(["candidate", "script", "name"]).optional(),
    /** 这次 run 跑时用的实参（journal 原样），供「再次运行」预填实参窗。 */
    runArgs: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();

export type TCodeWorkflowsForRunResult = z.infer<typeof tcodeWorkflowsForRunResultSchema>;

// 推荐 Prompt 的可信插件解析：UI 不拆解 stableId，也不从旧目录快照推断可安装性。
export const tcodePluginSuggestedReferenceStatusSchema = z.enum([
  "ready",
  "disabled",
  "missing",
  "conflict",
  "unavailable",
]);
export type TCodePluginSuggestedReferenceStatus = z.infer<
  typeof tcodePluginSuggestedReferenceStatusSchema
>;
export const tcodePluginOperationStateSchema = z.enum([
  "checking",
  "refreshing",
  "installing",
  "enabling",
  "cancelling",
  "cancelled",
  "complete",
  "failed",
]);
export type TCodePluginOperationState = z.infer<typeof tcodePluginOperationStateSchema>;
export const tcodePluginOperationProgressNotificationSchema = z
  .object({
    operationId: nonEmptyString,
    state: z.literal("refreshing"),
  })
  .strict();
export type TCodePluginOperationProgressNotification = z.infer<
  typeof tcodePluginOperationProgressNotificationSchema
>;
export const tcodePluginsResolveSuggestedReferenceParamsSchema = z
  .object({
    workspace: tcodeWorkspaceRefSchema,
    stableId: nonEmptyString,
    operationId: nonEmptyString,
    clientMode: tcodeDeliveryKindSchema,
    deliveryKind: tcodeDeliveryKindSchema,
  })
  .strict();
export type TCodePluginsResolveSuggestedReferenceParams = z.infer<
  typeof tcodePluginsResolveSuggestedReferenceParamsSchema
>;
export const tcodePluginsSetEnabledParamsSchema = z
  .object({
    workspace: tcodeWorkspaceRefSchema,
    pluginId: nonEmptyString,
    enabled: z.boolean(),
    operationId: nonEmptyString.optional(),
    scope: tcodePluginScopeSchema.optional(),
  })
  .strict();
export const tcodePluginsSetEnabledResultSchema = z
  .object({
    plugin: tcodePluginInfoSchema,
    enabled: z.boolean(),
  })
  .strict();
export type TCodePluginsSetEnabledResult = z.infer<typeof tcodePluginsSetEnabledResultSchema>;

/** 信任或撤销一个项目目录插件；只写目标 Host 的用户域记录，对新会话生效。 */
export const tcodePluginsWorkspaceTrustParamsSchema = z
  .object({
    workspace: tcodeWorkspaceRefSchema,
    pluginRoot: nonEmptyString,
    declarationDigest: z.string().regex(/^[a-f0-9]{64}$/u),
    trusted: z.boolean(),
  })
  .strict();
export const tcodePluginsWorkspaceTrustResultSchema = z
  .object({
    accepted: z.boolean(),
    reasonCode: z
      .enum(["workspace_plugin_declaration_changed", "workspace_plugin_trust_unavailable"])
      .optional(),
  })
  .strict();
export type TCodePluginsWorkspaceTrustResult = z.infer<
  typeof tcodePluginsWorkspaceTrustResultSchema
>;

/**
 * 目录条目的扩展摘要（docs/plugins/plugin-publishing.md §4.2–4.3）：插件要求的插件 API 版本范围与
 * 扩展申请的权限档位。CLI 只透传、只留这两个键；App 用 isExtensionEngineCompatible 判断。
 * grants 是开放的字符串数组：以后新增的档位不能让旧 App 整页解析失败。
 */
export const tcodePluginExtensionSummarySchema = z
  .object({
    engines: z.object({ tcode: z.string().min(1) }).strict(),
    grants: z.array(z.string()),
  })
  .strict();
export type TCodePluginExtensionSummary = z.infer<typeof tcodePluginExtensionSummarySchema>;

// 商店信息（Store Listing）：目录条目携带的展示性元数据（显示名/icon/分类/作者/链接/hero/
// 示例提示词），全部可选，UI 缺失时按降级矩阵处理（字母头像/隐藏区块/省略信息行）。
// i18n 采用 `<字段>I18n` map，locale 解析复用 shared 的 plugin-display-name helper。
/** 插件商店定向展示的区域：`cn` 国内登录入口，`global` 海外登录入口。 */
export const tcodePluginStoreRegionSchema = z.enum(["cn", "global"]);
export type TCodePluginStoreRegion = z.infer<typeof tcodePluginStoreRegionSchema>;

export const tcodePluginStoreListingSchema = z
  .object({
    displayName: z.string().optional(),
    displayNameI18n: z.record(z.string(), z.string()).optional(),
    descriptionI18n: z.record(z.string(), z.string()).optional(),
    icon: z.string().optional(),
    category: z.string().optional(),
    author: z.string().optional(),
    authorUrl: z.string().optional(),
    homepage: z.string().optional(),
    privacyPolicy: z.string().optional(),
    termsOfService: z.string().optional(),
    heroImage: z.string().optional(),
    examplePrompts: z.array(z.string()).optional(),
    examplePromptsI18n: z.record(z.string(), z.array(z.string())).optional(),
    /**
     * 需要付费套餐才好用的插件：市场目录条目声明 `requiresPaidPlan: true`，
     * UI 在标题右侧展示提示图标。描述的是「使用条件」而非「插件是收费商品」——
     * 不参与安装门禁与计费，命名也不绑定具体套餐商品名。
     */
    requiresPaidPlan: z.boolean().optional(),
    /**
     * 带扩展的插件：只在 plugins/overview 带 includeExtensionSummary 时出现（§4.3 能力位）。
     * 已装插件的 listing 来自目录最新版条目，所以这里是最新版的摘要。
     */
    extensionSummary: tcodePluginExtensionSummarySchema.optional(),
    /**
     * 目录条目声明的可见区域：`cn` 国内、`global` 海外；缺省表示所有区域可见。
     * CLI 只透传这两个值（未知值在 CLI 读目录时丢弃），UI 按当前登录区域过滤商店浏览列表。
     */
    regions: z.array(tcodePluginStoreRegionSchema).optional(),
  })
  .strict();
export type TCodePluginStoreListing = z.infer<typeof tcodePluginStoreListingSchema>;

export const tcodePluginsResolveSuggestedReferenceResultSchema = z
  .object({
    stableId: nonEmptyString,
    status: tcodePluginSuggestedReferenceStatusSchema,
    marketplace: nonEmptyString.optional(),
    pluginName: nonEmptyString.optional(),
    sourceTrust: z.literal("official").optional(),
    // 官方 Marketplace listing 的可选展示投影；不参与身份、安装或权限判断。
    icon: z.string().optional(),
    listing: tcodePluginStoreListingSchema.optional(),
    diagnostics: z.array(tcodePluginDiagnosticSchema),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.status !== "ready" && value.status !== "disabled" && value.status !== "missing") {
      return;
    }
    if (!value.marketplace || !value.pluginName || value.sourceTrust !== "official") {
      context.addIssue({
        code: "custom",
        message: "actionable suggested Plugin results require trusted install identity",
      });
    }
  });
export type TCodePluginsResolveSuggestedReferenceResult = z.infer<
  typeof tcodePluginsResolveSuggestedReferenceResultSchema
>;

export const tcodePluginMarketplaceSummarySchema = z
  .object({
    id: nonEmptyString,
    name: nonEmptyString,
    source: jsonObjectSchema,
    description: z.string().optional(),
    lastUpdated: z.string().optional(),
    pluginCount: z.number().int().nonnegative(),
    isOfficial: z.boolean().optional(),
    // 目录顶层 featured 策展名单（商店「公开」分段 Featured 区）。
    featured: z.array(z.string()).optional(),
    refreshFailure: z
      .object({
        code: z.string(),
        failedAt: z.string(),
        message: z.string(),
      })
      .strict()
      .optional(),
  })
  .strict();
export type TCodePluginMarketplaceSummary = z.infer<typeof tcodePluginMarketplaceSummarySchema>;

export const tcodeAvailablePluginSummarySchema = z
  .object({
    id: nonEmptyString,
    name: nonEmptyString,
    marketplace: nonEmptyString,
    description: z.string().optional(),
    version: z.string().optional(),
    installed: z.boolean(),
    componentTypes: z.array(z.string()).optional(),
    listing: tcodePluginStoreListingSchema.optional(),
  })
  .strict();
export type TCodeAvailablePluginSummary = z.infer<typeof tcodeAvailablePluginSummarySchema>;

export const tcodeInstalledPluginSummarySchema = z
  .object({
    id: nonEmptyString,
    name: nonEmptyString,
    marketplace: nonEmptyString,
    description: z.string().optional(),
    version: z.string().optional(),
    enabled: z.boolean(),
    scope: tcodePluginScopeSchema,
    installPath: z.string().optional(),
    installedAt: z.string().optional(),
    componentTypes: z.array(z.string()).optional(),
    hookDetails: z.array(tcodePluginHookDetailSchema).optional(),
    updateStatus: z.enum(["none", "update-available", "version-changed"]).optional(),
    latestVersion: z.string().optional(),
    listing: tcodePluginStoreListingSchema.optional(),
  })
  .strict();
export type TCodeInstalledPluginSummary = z.infer<typeof tcodeInstalledPluginSummarySchema>;

export const tcodePluginsOverviewParamsSchema = z
  .object({
    workspace: tcodeWorkspaceRefSchema,
    configScope: tcodePluginScopeSchema.optional(),
    /** 要商店信息里的 extensionSummary。只发给声明了 pluginExtensionSummary 的 CLI（§4.3）。 */
    includeExtensionSummary: z.boolean().optional(),
  })
  .strict();
export const tcodePluginsOverviewResultSchema = z
  .object({
    marketplaces: z.array(tcodePluginMarketplaceSummarySchema),
    availablePlugins: z.array(tcodeAvailablePluginSummarySchema),
    installedPlugins: z.array(tcodeInstalledPluginSummarySchema),
    restorableBuiltins: z.array(tcodeAvailablePluginSummarySchema),
    diagnostics: z.array(tcodePluginDiagnosticSchema),
    capability: z
      .object({
        supported: z.boolean(),
        reason: z.string().optional(),
      })
      .strict(),
  })
  .strict();
export type TCodePluginsOverviewResult = z.infer<typeof tcodePluginsOverviewResultSchema>;

export const tcodePluginsMarketplaceAddParamsSchema = z
  .object({
    workspace: tcodeWorkspaceRefSchema,
    source: nonEmptyString,
    dryRun: z.boolean().optional(),
    operationId: nonEmptyString.optional(),
  })
  .strict();
export const tcodePluginsMarketplaceRemoveParamsSchema = z
  .object({
    workspace: tcodeWorkspaceRefSchema,
    marketplace: nonEmptyString,
  })
  .strict();
export const tcodePluginsMarketplaceUpdateParamsSchema = z
  .object({
    workspace: tcodeWorkspaceRefSchema,
    marketplace: nonEmptyString.optional(),
    operationId: nonEmptyString.optional(),
  })
  .strict();
export const tcodePluginsMarketplaceMutationResultSchema = z
  .object({
    marketplace: tcodePluginMarketplaceSummarySchema.optional(),
    marketplaces: z.array(tcodePluginMarketplaceSummarySchema).optional(),
    diagnostics: z.array(tcodePluginDiagnosticSchema).optional(),
  })
  .strict();
export type TCodePluginsMarketplaceMutationResult = z.infer<
  typeof tcodePluginsMarketplaceMutationResultSchema
>;

export const tcodePluginsInstallParamsSchema = z
  .object({
    workspace: tcodeWorkspaceRefSchema,
    pluginName: nonEmptyString,
    marketplace: nonEmptyString,
    scope: tcodePluginScopeSchema.optional(),
    dryRun: z.boolean().optional(),
    operationId: nonEmptyString.optional(),
  })
  .strict();
export const tcodePluginsCancelOperationParamsSchema = z
  .object({
    operationId: nonEmptyString,
  })
  .strict();
export type TCodePluginsCancelOperationParams = z.infer<
  typeof tcodePluginsCancelOperationParamsSchema
>;

export const tcodePluginsCancelOperationResultSchema = z
  .object({
    operationId: nonEmptyString,
    cancelled: z.boolean(),
  })
  .strict();
export type TCodePluginsCancelOperationResult = z.infer<
  typeof tcodePluginsCancelOperationResultSchema
>;
export const tcodePluginsUninstallParamsSchema = z
  .object({
    workspace: tcodeWorkspaceRefSchema,
    pluginId: nonEmptyString.optional(),
    pluginName: nonEmptyString.optional(),
    marketplace: nonEmptyString.optional(),
    removeCache: z.boolean().optional(),
  })
  .strict();
export const tcodePluginsInstallResultSchema = z
  .object({
    installedPlugins: z.array(tcodeInstalledPluginSummarySchema),
    dependencyClosure: z.array(z.string()),
    diagnostics: z.array(tcodePluginDiagnosticSchema),
  })
  .strict();
export type TCodePluginsInstallResult = z.infer<typeof tcodePluginsInstallResultSchema>;

export const tcodePluginsUninstallResultSchema = z
  .object({
    removedPlugin: tcodeInstalledPluginSummarySchema.optional(),
    diagnostics: z.array(tcodePluginDiagnosticSchema),
  })
  .strict();
export type TCodePluginsUninstallResult = z.infer<typeof tcodePluginsUninstallResultSchema>;

export const tcodePluginsUpdateParamsSchema = z
  .object({
    workspace: tcodeWorkspaceRefSchema,
    pluginId: nonEmptyString.optional(),
    marketplace: nonEmptyString.optional(),
  })
  .strict();
export const tcodePluginsRestoreBuiltinParamsSchema = z
  .object({
    workspace: tcodeWorkspaceRefSchema,
    pluginId: nonEmptyString,
  })
  .strict();
export const tcodePluginsRestoreBuiltinResultSchema = z
  .object({
    pluginId: nonEmptyString,
    diagnostics: z.array(tcodePluginDiagnosticSchema),
  })
  .strict();
export type TCodePluginsRestoreBuiltinResult = z.infer<
  typeof tcodePluginsRestoreBuiltinResultSchema
>;

export const tcodePluginsConfigureParamsSchema = z
  .object({
    workspace: tcodeWorkspaceRefSchema,
    pluginId: nonEmptyString,
    options: jsonObjectSchema,
    clearOptionKeys: z.array(nonEmptyString).optional(),
    scope: tcodePluginScopeSchema.optional(),
    dryRun: z.boolean().optional(),
  })
  .strict();
export const tcodePluginsConfigureResultSchema = z
  .object({
    pluginId: nonEmptyString,
    diagnostics: z.array(tcodePluginDiagnosticSchema),
  })
  .strict();
export type TCodePluginsConfigureResult = z.infer<typeof tcodePluginsConfigureResultSchema>;

export const tcodePluginsResetConfigParamsSchema = z
  .object({
    workspace: tcodeWorkspaceRefSchema,
    pluginId: nonEmptyString,
    scope: tcodePluginScopeSchema.optional(),
  })
  .strict();
export type TCodePluginsResetConfigParams = z.infer<typeof tcodePluginsResetConfigParamsSchema>;

export const tcodePluginsValidateParamsSchema = z
  .object({
    workspace: tcodeWorkspaceRefSchema,
    pluginName: nonEmptyString.optional(),
    marketplace: nonEmptyString.optional(),
    source: nonEmptyString.optional(),
  })
  .strict();
export const tcodePluginsValidateResultSchema = z
  .object({
    ok: z.boolean(),
    diagnostics: z.array(tcodePluginDiagnosticSchema),
    compatibility: z
      .object({
        runnable: z.array(z.string()),
        diagnosticOnly: z.array(z.string()),
        unsupported: z.array(z.string()),
      })
      .strict(),
  })
  .strict();
export type TCodePluginsValidateResult = z.infer<typeof tcodePluginsValidateResultSchema>;

// plugins/describe：按需枚举单个插件的组件「名称 + 描述」。
// 已安装插件读本地缓存目录；未安装候选按需解析/临时 clone 源后枚举再清理。
export const tcodePluginsDescribeParamsSchema = z
  .object({
    workspace: tcodeWorkspaceRefSchema,
    pluginName: nonEmptyString,
    marketplace: nonEmptyString,
  })
  .strict();
export const tcodePluginsDescribeResultSchema = z
  .object({
    components: z.array(tcodePluginComponentGroupSchema),
    diagnostics: z.array(tcodePluginDiagnosticSchema).optional(),
    // 插件包内 plugin.json 的展示性回退字段；未安装候选详情页信息区在商店 listing 缺失时兜底。
    metadata: z
      .object({
        author: z.string().optional(),
        authorUrl: z.string().optional(),
        homepage: z.string().optional(),
        version: z.string().optional(),
      })
      .strict()
      .optional(),
  })
  .strict();
export type TCodePluginsDescribeResult = z.infer<typeof tcodePluginsDescribeResultSchema>;

export const tcodeAutomationScheduleRuleSchema = z
  .object({
    unit: z.enum(["minute", "hourly", "daily", "weekly", "monthly", "yearly"]),
    interval: z.number().int().positive(),
    hour: z.number().int().min(0).max(23),
    minute: z.number().int().min(0).max(59),
    anchorAt: z.number().int(),
    weekdays: z.array(z.number().int().min(0).max(6)).optional(),
    monthDays: z.array(z.number().int().min(1).max(31)).optional(),
    /** yearly 用：1-12 人类月份。缺省回退 anchorAt 的月份（兼容未写该字段的旧记录）。 */
    months: z.array(z.number().int().min(1).max(12)).optional(),
    monthlyMode: z.enum(["date", "weekday"]).optional(),
  })
  .strict();
export type TCodeAutomationScheduleRuleProtocol = z.infer<typeof tcodeAutomationScheduleRuleSchema>;

/** 会话侧长间隔周期 carrier 的 unit 枚举（与 scheduleRule.unit 同集）。 */
export const tcodeAutomationIntervalUnitSchema = z.enum([
  "minute",
  "hourly",
  "daily",
  "weekly",
  "monthly",
  "yearly",
]);

export const tcodeAutomationProtocolSchema = z
  .object({
    automationId: nonEmptyString,
    title: z.string(),
    cronExpr: nonEmptyString,
    prompt: nonEmptyString,
    modelSelection: modelSelectionSchema.optional(),
    mode: tcodeTaskModeSchema.optional(),
    targetTaskId: nonEmptyString.optional(),
    enabled: z.boolean(),
    lifecycleStatus: z.enum(["active", "completed", "failed", "paused"]),
    nextRunAt: timestampMsSchema.optional(),
    lastRunAt: timestampMsSchema.optional(),
    runCount: z.number().int().nonnegative(),
    recurring: z.boolean(),
    maxRuns: z.number().int().positive().optional(),
    // 自定义重复规则；缺省时调度回退到解析 cronExpr。会话卡片必须读到本字段才能展示
    // cron 无法表达的真实间隔（如每50小时、每40天，兼容 cronExpr 只是 0 * * * *）。
    scheduleRule: tcodeAutomationScheduleRuleSchema.optional(),
  })
  .strict();
export type TCodeAutomationProtocol = z.infer<typeof tcodeAutomationProtocolSchema>;

export const tcodeAutomationCreateParamsSchema = z
  .object({
    title: z.string().optional(),
    cronExpr: nonEmptyString,
    relativeDelayMinutes: z.number().int().positive().max(525_600).optional(),
    prompt: nonEmptyString,
    modelSelection: modelSelectionSchema.optional(),
    mode: tcodeTaskModeSchema.optional(),
    targetTaskId: nonEmptyString.optional(),
    recurring: z.boolean().optional(),
    maxRuns: z.number().int().positive().optional(),
    // 会话侧自定义重复 carrier：每 N 分钟/小时/天/周/月/年均通过此字段归一化为权威 scheduleRule，
    // cronExpr 仅作合法兼容展示。
    intervalUnit: tcodeAutomationIntervalUnitSchema.optional(),
    interval: z.number().int().min(1).max(200).optional(),
  })
  .strict()
  // intervalUnit 与 interval 必须配对提交（只传一个无法确定真实间隔）。
  .refine((input) => (input.intervalUnit === undefined) === (input.interval === undefined), {
    message: "intervalUnit and interval must be set together",
    path: ["interval"],
  })
  // 周期 carrier 与一次性相对延迟语义冲突，禁止同传。
  .refine((input) => input.intervalUnit === undefined || input.relativeDelayMinutes === undefined, {
    message: "intervalUnit cannot combine with a relative delayMinutes",
    path: ["intervalUnit"],
  })
  .refine((input) => input.intervalUnit === undefined || input.recurring !== false, {
    message: "intervalUnit is a recurring carrier and cannot combine with recurring=false",
    path: ["recurring"],
  })
  .refine((input) => input.intervalUnit === undefined || input.maxRuns === undefined, {
    message: "intervalUnit is a recurring carrier and cannot combine with maxRuns",
    path: ["maxRuns"],
  });
export type TCodeAutomationCreateProtocolParams = z.infer<typeof tcodeAutomationCreateParamsSchema>;

export const tcodeAutomationCreateResultSchema = z
  .object({ automation: tcodeAutomationProtocolSchema })
  .strict();
export type TCodeAutomationCreateProtocolResult = z.infer<typeof tcodeAutomationCreateResultSchema>;

export const tcodeAutomationUpdateParamsSchema = z
  .object({
    automationId: nonEmptyString,
    title: nonEmptyString.optional(),
    cronExpr: nonEmptyString.optional(),
    prompt: nonEmptyString.optional(),
    recurring: z.boolean().optional(),
    maxRuns: z.number().int().positive().nullable().optional(),
    // 会话侧自定义重复 carrier（同 create 侧语义）。
    intervalUnit: tcodeAutomationIntervalUnitSchema.optional(),
    interval: z.number().int().min(1).max(200).optional(),
  })
  .strict()
  .refine(
    (input) =>
      input.title !== undefined ||
      input.cronExpr !== undefined ||
      input.prompt !== undefined ||
      input.recurring !== undefined ||
      input.maxRuns !== undefined ||
      input.intervalUnit !== undefined,
    { message: "automation update requires at least one field" },
  )
  .refine((input) => input.maxRuns !== null || input.recurring === true, {
    message: "clearing maxRuns requires recurring=true",
    path: ["maxRuns"],
  })
  .refine((input) => input.recurring !== true || typeof input.maxRuns !== "number", {
    message: "recurring=true cannot be combined with a numeric maxRuns",
    path: ["maxRuns"],
  })
  // intervalUnit 与 interval 必须配对提交（同 create 侧语义）。
  .refine((input) => (input.intervalUnit === undefined) === (input.interval === undefined), {
    message: "intervalUnit and interval must be set together",
    path: ["interval"],
  })
  .refine((input) => input.intervalUnit === undefined || input.recurring !== false, {
    message: "intervalUnit is a recurring carrier and cannot combine with recurring=false",
    path: ["recurring"],
  })
  .refine(
    (input) =>
      input.intervalUnit === undefined ||
      input.maxRuns === undefined ||
      (input.maxRuns === null && input.recurring === true),
    {
      message:
        "intervalUnit is a recurring carrier and only allows maxRuns=null with recurring=true",
      path: ["maxRuns"],
    },
  );
export type TCodeAutomationUpdateProtocolParams = z.infer<typeof tcodeAutomationUpdateParamsSchema>;
export const tcodeAutomationUpdateResultSchema = z
  .object({ automation: tcodeAutomationProtocolSchema })
  .strict();
export type TCodeAutomationUpdateProtocolResult = z.infer<typeof tcodeAutomationUpdateResultSchema>;

export const tcodeAutomationListParamsSchema = z.object({}).strict();
export type TCodeAutomationListProtocolParams = z.infer<typeof tcodeAutomationListParamsSchema>;
export const tcodeAutomationListResultSchema = z
  .object({ automations: z.array(tcodeAutomationProtocolSchema) })
  .strict();
export type TCodeAutomationListProtocolResult = z.infer<typeof tcodeAutomationListResultSchema>;

export const tcodeAutomationCheckTaskBindingParamsSchema = z
  .object({ targetTaskId: nonEmptyString })
  .strict();
export type TCodeAutomationCheckTaskBindingProtocolParams = z.infer<
  typeof tcodeAutomationCheckTaskBindingParamsSchema
>;
export const tcodeAutomationCheckTaskBindingResultSchema = z
  .object({ bound: z.boolean() })
  .strict();
export type TCodeAutomationCheckTaskBindingProtocolResult = z.infer<
  typeof tcodeAutomationCheckTaskBindingResultSchema
>;

export const tcodeAutomationDeleteParamsSchema = z
  .object({ automationId: nonEmptyString })
  .strict();
export type TCodeAutomationDeleteProtocolParams = z.infer<typeof tcodeAutomationDeleteParamsSchema>;
export const tcodeAutomationDeleteResultSchema = z.object({ deleted: z.boolean() }).strict();
export type TCodeAutomationDeleteProtocolResult = z.infer<typeof tcodeAutomationDeleteResultSchema>;

/** 目标由CLI当前执行轮身份注入，Host仅在绑定工作区内条件暂停。 */
export const tcodeAutomationPauseParamsSchema = z.object({ automationId: nonEmptyString }).strict();
export type TCodeAutomationPauseProtocolParams = z.infer<typeof tcodeAutomationPauseParamsSchema>;
export const tcodeAutomationPauseResultSchema = z.object({ paused: z.boolean() }).strict();
export type TCodeAutomationPauseProtocolResult = z.infer<typeof tcodeAutomationPauseResultSchema>;

// ---- Off-Peak（闲时任务）会话内创建协议----
// 与 automation 兄弟并列（独立域，禁止互相复用标记/表）。workspace 由 host 端从
// 当前 session 注入，不进协议参数（对称 automation/create）。permissionMode 只开放产品
// 四档词表；缺省解析在 host 端（yolo / allowed_models 末位 / 最高推理档）。
export const tcodeOffPeakPermissionModeSchema = z.enum(["build", "edit", "plan", "yolo"]);
export type TCodeOffPeakProtocolPermissionMode = z.infer<typeof tcodeOffPeakPermissionModeSchema>;

export const tcodeOffPeakCreateParamsSchema = z
  .object({
    title: nonEmptyString,
    prompt: nonEmptyString,
    permissionMode: tcodeOffPeakPermissionModeSchema.optional(),
    model: nonEmptyString.optional(),
    thoughtLevel: nonEmptyString.optional(),
    // 会话内创建绑定当前会话（对齐 automation/create 的 targetTaskId），由 CLI 端口填入。
    boundSessionId: nonEmptyString.optional(),
  })
  .strict();
export type TCodeOffPeakCreateProtocolParams = z.infer<typeof tcodeOffPeakCreateParamsSchema>;

// 协议侧任务快照：轮尾卡片与 OffPeakList 的最小字段面。
// 不暴露 serverTicketId（跨边界禁带）。
export const tcodeOffPeakTaskSnapshotSchema = z
  .object({
    offPeakTaskId: nonEmptyString,
    title: z.string(),
    status: z.enum(["queued", "paused", "running", "completed", "failed", "cancelled"]),
    queuePosition: z.number().int().positive().optional(),
    sessionId: nonEmptyString.optional(),
    createdAt: z.number().int().nonnegative(),
  })
  .strict();
export type TCodeOffPeakTaskProtocolSnapshot = z.infer<typeof tcodeOffPeakTaskSnapshotSchema>;

// 失败分类跨协议保真（镜像 shared OffPeakTaskCreateResult 的判别联合，错误不降级为字符串）。
// model 白名单预校失败复用 client_validation 分类 + errorCode "model_not_allowed"，不扩分类枚举。
export const tcodeOffPeakCreateResultSchema = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), task: tcodeOffPeakTaskSnapshotSchema }).strict(),
  z
    .object({
      ok: z.literal(false),
      failureStage: z.enum(["client_validation", "ticket_request", "local_persist"]),
      errorCategory: z.enum([
        "client_validation",
        "eligibility_3101",
        "quota_3103",
        "network",
        "invalid_response",
        "local_persist",
        "unknown",
      ]),
      errorCode: z.string(),
    })
    .strict(),
]);
export type TCodeOffPeakCreateProtocolResult = z.infer<typeof tcodeOffPeakCreateResultSchema>;

export const tcodeOffPeakListParamsSchema = z.object({}).strict();
export type TCodeOffPeakListProtocolParams = z.infer<typeof tcodeOffPeakListParamsSchema>;
export const tcodeOffPeakListResultSchema = z
  .object({ tasks: z.array(tcodeOffPeakTaskSnapshotSchema) })
  .strict();
export type TCodeOffPeakListProtocolResult = z.infer<typeof tcodeOffPeakListResultSchema>;

export const tcodeProtocolMethods = {
  appControlListProjects: appControlProtocol.listProjects.method,
  appControlListSessions: appControlProtocol.listSessions.method,
  appControlReadSession: appControlProtocol.readSession.method,
  appControlCreateSession: appControlProtocol.createSession.method,
  appControlForkSession: appControlProtocol.forkSession.method,
  appControlSendToSession: appControlProtocol.sendToSession.method,
  appControlWaitSessions: appControlProtocol.waitSessions.method,
  appControlInterruptSession: appControlProtocol.interruptSession.method,
  appControlRenameSession: appControlProtocol.renameSession.method,
  appControlOpenSession: appControlProtocol.openSession.method,
  appControlSetSessionArchived: appControlProtocol.setSessionArchived.method,
  appControlSetSessionPinned: appControlProtocol.setSessionPinned.method,
  appControlCancel: appControlCancelMethod,
  runtimeCapabilities: "runtime/capabilities",
  computerUseOperationEvent: "computer-use/operation-event",
  sessionCreate: "session/create",
  sessionResume: "session/resume",
  sessionList: "session/list",
  sessionSubagents: "session/subagents",
  sessionRequestRuntimePreferences: "session/requestRuntimePreferences",
  subagentsReadRuntimeConfig: "subagents/readRuntimeConfig",
  sessionReadReplyLanguage: "session/readReplyLanguage",
  sessionRead: "session/read",
  sessionMessages: "session/messages",
  sessionEvents: "session/events",
  sessionDebug: "session/debug",
  sessionSubscribe: "session/subscribe",
  // @deprecated（部分）：send 主路径已收敛 v4 sendText；仅剩 adapter 附件
  // 回退分支消费（v4 attachmentRef 上传/寄存命令面未建模），待附件命令面落地后移除。
  sessionSend: "session/send",
  // @deprecated：host 客户端方法已删（stop 已收敛 v4 stop 命令）。
  // wire case 留兼容（transport bypass 名单仍引用），随旧词整体删除时一并移除。
  sessionStop: "session/stop",
  // @deprecated：host 客户端方法已删（已收敛 v4 cancelBackgroundWork 命令）。
  // wire case 留兼容，随旧词整体删除时一并移除。
  sessionCancelBackgroundTask: "session/cancelBackgroundTask",
  // @deprecated：host 客户端方法已删（v4 forkAssistant 原生 handler 经
  // forkSessionAtMessage 钩子直调 server-operations.forkSession op）。wire case 与
  // fork params/result schema 保留＝op 存活面；fork record 归 v4 原生重写。
  sessionFork: "session/fork",
  sessionCompact: "session/compact",
  sessionGoal: "session/goal",
  sessionClose: "session/close",
  sessionReleaseUnderDirectory: "session/releaseUnderDirectory",
  // setModel 仍被 tcodeSessionService 的 desktop 旧链路消费；replayable
  // switchModelConfig 已直接由目标 Environment Registry 解析 Selection。
  sessionSetModel: "session/setModel",
  // replayable facade 的思考深度/模式已收敛 v4 switchModelConfig/
  // switchCollaborationMode；剩余消费 = tcodeSessionService（desktop 旧链路，随
  // 桌面 v4 UI 收口清零）与 setMode 的 auto 值残留（v4 值域刻意排除 auto）。
  sessionSetThoughtLevel: "session/setThoughtLevel",
  sessionSetMode: "session/setMode",
  workspaceReadPresentation: "workspace/readPresentation",
  workspaceHookTrustGrant: "workspace/hooks/trustGrant",
  // 进程级 Account Provider Config 与 workspace 运行目录分离。
  providerUpdateAccountConfig: "provider/updateAccountConfig",
  workspaceUpdateInteractionPreferences: "workspace/updateInteractionPreferences",
  workspaceUpdateModelIoPreferences: "workspace/updateModelIoPreferences",
  // Off-Peak 工具面门禁是 workspace 级事实（灰度 + 本地/远程），由 host 在 agent 就绪时同步；
  // CLI 对 legacy create/resume 与 v4 冷恢复统一读取。旧 CLI method-not-found → host 降级忽略。
  workspaceUpdateOffPeakToolPolicy: "workspace/updateOffPeakToolPolicy",
  // 动态工作流灰度门禁：同 Off-Peak 的同步模式。
  workspaceUpdateDynamicWorkflowPolicy: "workspace/updateDynamicWorkflowPolicy",
  // LLM 执行面在 CLI，直连不可行；消费仅 services 内部
  // （commit message），待 v4 workspace 查询/命令面覆盖后移除。
  workspaceGenerateText: "workspace/generateText",
  workspaceCancelGenerateText: "workspace/cancelGenerateText",
  providerTestModelConnectivity: "provider/testModelConnectivity",
  mcpList: "mcp/list",
  workspaceMcpTrust: "workspace/mcp/trust",
  mcpRuntimeMaintenance: "mcp/runtimeMaintenance",
  pluginsList: "plugins/list",
  pluginsReferenceCatalog: "plugins/referenceCatalog",
  pluginsReferenceCatalogWithCategory: "plugins/referenceCatalogWithCategory",
  skillsReferenceCatalog: "skills/referenceCatalog",
  // 已保存工作流的 GUI 中枢：workspace 级、无会话。
  workflowsList: "workflows/list",
  workflowsGet: "workflows/get",
  workflowsUpdateMeta: "workflows/updateMeta",
  workflowsDelete: "workflows/delete",
  workflowsRuns: "workflows/runs",
  // 在项目档 / 全局档之间移动同名文件。
  workflowsMove: "workflows/move",
  pluginsResolveSuggestedReference: "plugins/resolveSuggestedReference",
  pluginsSetEnabled: "plugins/setEnabled",
  pluginsWorkspaceTrust: "plugins/workspaceTrust",
  pluginsOverview: "plugins/overview",
  pluginsMarketplaceAdd: "plugins/marketplace/add",
  pluginsMarketplaceRemove: "plugins/marketplace/remove",
  pluginsMarketplaceUpdate: "plugins/marketplace/update",
  pluginsInstall: "plugins/install",
  pluginsCancelOperation: "plugins/cancelOperation",
  pluginsUninstall: "plugins/uninstall",
  pluginsUpdate: "plugins/update",
  pluginsRestoreBuiltin: "plugins/restoreBuiltin",
  pluginsConfigure: "plugins/configure",
  pluginsResetConfig: "plugins/resetConfig",
  pluginsValidate: "plugins/validate",
  pluginsDescribe: "plugins/describe",
  // 扩展 settings 能力读本插件 user 层有效值（含敏感值）；旧 CLI method-not-found → App 当作不支持。
  pluginsReadUserOptions: "plugins/readUserOptions",
  // 输入框 `@` 面板的 MCP 工具候选项：只在内存里的会话上调插件工具；旧 CLI method-not-found → 不显示这一组。
  pluginsMentionItems: "plugins/mentionItems",
  automationCreate: "automation/create",
  automationUpdate: "automation/update",
  automationCheckTaskBinding: "automation/checkTaskBinding",
  automationList: "automation/list",
  automationDelete: "automation/delete",
  automationPause: "automation/pause",
  // Off-Peak 会话内创建：与 automation 兄弟并列的独立方法族。
  offPeakCreate: "offPeak/create",
  offPeakList: "offPeak/list",
  // @deprecated：host 消费已清零（tcodeAgentService 改走 v4/usage/stats）。
  // 仅剩 CLI server 的 wire 兼容 case；随旧词整体删除时一并移除。
  usageStats: "usage/stats",
  // TCode Protocol 对 agent 只暴露 session-first 方法；task 是 UI 投影概念，不能泄露进协议方法名。
  // @deprecated：host 已改走 v4/conversation/usage；后续与 usage/stats 一并移除。
  sessionUsage: "session/usage",
  // 资源管理器：CLI 回报其 MCP 子进程 pid 与插件归属（纯内存，无 I/O），采样在 Host 侧完成。
  processChildProcesses: "process/childProcesses",
  interactionRequestPermission: "interaction/requestPermission",
  interactionRequestUserInput: "interaction/requestUserInput",
  interactionRequestProviderRuntimeHeaders: "interaction/requestProviderRuntimeHeaders",
  interactionRequestOfficialMcpAuthHeaders: "interaction/requestOfficialMcpAuthHeaders",
  interactionRequestCredentialCipher: "interaction/requestCredentialCipher",
  // browser-use 反向请求由 agent 发起，host 转给 main 中的 CDP executor。
  interactionBrowserList: "interaction/browserList",
  interactionBrowserExecute: "interaction/browserExecute",

  mcpReadResource: "mcp/readResource",
  mcpUiOpenInstance: "mcp/uiOpenInstance",
  mcpUiCloseInstance: "mcp/uiCloseInstance",
  mcpUiValidateInstance: "mcp/uiValidateInstance",
  mcpUiSampling: "mcp/uiSampling",
  mcpUiCancelSampling: "mcp/uiCancelSampling",
  mcpUiCallTool: "mcp/uiCallTool",
  mcpUiCancelCall: "mcp/uiCancelCall",
  mcpUiReadResource: "mcp/uiReadResource",
  mcpUiListResources: "mcp/uiListResources",
  mcpUiListResourceTemplates: "mcp/uiListResourceTemplates",
  mcpUiSubscribeResource: "mcp/uiSubscribeResource",
  mcpUiUnsubscribeResource: "mcp/uiUnsubscribeResource",
  // App-Provided Tools：页面工具登记 / 注销，与模型调用的认领 / 回传（信箱投递走 v4 live 增量）。
  mcpUiRegisterAppTools: "mcp/uiRegisterAppTools",
  mcpUiUnregisterAppTools: "mcp/uiUnregisterAppTools",
  mcpUiClaimAppToolCall: "mcp/uiClaimAppToolCall",
  mcpUiResolveAppToolCall: "mcp/uiResolveAppToolCall",
  pluginsListUiSurfaces: "plugins/listUiSurfaces",
  // 完成卡的「直接保存」与「已保存」判定（docs/dynamic-workflow/transcript-and-notifications.md）：
  // 前者按 runId 从 journal 取脚本落盘，后者回答「这次 run 对应哪个已保存工作流」。
  workflowsSave: "workflows/save",
  workflowsForRun: "workflows/forRun",

  processNetworkCapture: "process/networkCapture",
} as const;

export type TCodeProtocolMethod = (typeof tcodeProtocolMethods)[keyof typeof tcodeProtocolMethods];

export const tcodeProtocolEmptyResultSchema = z.object({}).strict();

// 最新 V4 主链已不再依赖旧版全量方法表；这里仅保留仍被兼容测试和 browser broker
// 消费的最小契约集合，避免重新引入已移除的 legacy 方法。
export const tcodeProtocolSessionMethodContracts = {
  [tcodeProtocolMethods.workspaceHookTrustGrant]: {
    params: tcodeWorkspaceHookTrustGrantParamsSchema,
    result: tcodeWorkspaceHookTrustGrantResultSchema,
  },
  [tcodeProtocolMethods.mcpList]: {
    params: tcodeMcpListParamsSchema,
    result: tcodeMcpListResultSchema,
  },
  [tcodeProtocolMethods.workspaceMcpTrust]: {
    params: tcodeWorkspaceMcpTrustParamsSchema,
    result: tcodeWorkspaceMcpTrustResultSchema,
  },
  [tcodeProtocolMethods.mcpRuntimeMaintenance]: {
    params: tcodeMcpRuntimeMaintenanceParamsSchema,
    result: tcodeMcpRuntimeMaintenanceResultSchema,
  },
  [tcodeProtocolMethods.interactionBrowserList]: {
    params: tcodeBrowserListParamsSchema,
    result: tcodeBrowserListResultSchema,
  },
  [tcodeProtocolMethods.interactionBrowserExecute]: {
    params: tcodeBrowserExecuteParamsSchema,
    result: tcodeBrowserExecuteResultSchema,
  },

  [tcodeProtocolMethods.mcpUiOpenInstance]: {
    params: tcodeMcpUiOpenInstanceParamsSchema,
    result: tcodeMcpUiOpenInstanceResultSchema,
  },
  [tcodeProtocolMethods.mcpUiCloseInstance]: {
    params: tcodeMcpUiCloseInstanceParamsSchema,
    result: tcodeMcpUiCloseInstanceResultSchema,
  },
  [tcodeProtocolMethods.mcpUiValidateInstance]: {
    params: tcodeMcpUiCloseInstanceParamsSchema,
    result: tcodeMcpUiResourceSubscriptionResultSchema,
  },
  [tcodeProtocolMethods.mcpReadResource]: {
    params: tcodeMcpReadResourceParamsSchema,
    result: tcodeMcpReadResourceResultSchema,
  },
  [tcodeProtocolMethods.mcpUiSampling]: {
    params: tcodeMcpUiSamplingParamsSchema,
    result: tcodeMcpUiSamplingResultSchema,
  },
  [tcodeProtocolMethods.mcpUiCancelSampling]: {
    params: tcodeMcpUiCancelSamplingParamsSchema,
    result: tcodeMcpUiCancelCallResultSchema,
  },
  [tcodeProtocolMethods.mcpUiCallTool]: {
    params: tcodeMcpUiCallToolParamsSchema,
    result: tcodeMcpUiCallToolResultSchema,
  },
  [tcodeProtocolMethods.mcpUiCancelCall]: {
    params: tcodeMcpUiCancelCallParamsSchema,
    result: tcodeMcpUiCancelCallResultSchema,
  },
  [tcodeProtocolMethods.mcpUiReadResource]: {
    params: tcodeMcpUiReadResourceParamsSchema,
    result: tcodeMcpUiReadResourceResultSchema,
  },
  [tcodeProtocolMethods.mcpUiListResources]: {
    params: tcodeMcpUiListResourcesParamsSchema,
    result: tcodeMcpUiListResourcesResultSchema,
  },
  [tcodeProtocolMethods.mcpUiListResourceTemplates]: {
    params: tcodeMcpUiListResourcesParamsSchema,
    result: tcodeMcpUiListResourceTemplatesResultSchema,
  },
  [tcodeProtocolMethods.mcpUiSubscribeResource]: {
    params: tcodeMcpUiResourceSubscriptionParamsSchema,
    result: tcodeMcpUiResourceSubscriptionResultSchema,
  },
  [tcodeProtocolMethods.mcpUiUnsubscribeResource]: {
    params: tcodeMcpUiResourceSubscriptionParamsSchema,
    result: tcodeMcpUiResourceSubscriptionResultSchema,
  },
  [tcodeProtocolMethods.mcpUiRegisterAppTools]: {
    params: tcodeMcpUiRegisterAppToolsParamsSchema,
    result: tcodeMcpUiRegisterAppToolsResultSchema,
  },
  [tcodeProtocolMethods.mcpUiUnregisterAppTools]: {
    params: tcodeMcpUiUnregisterAppToolsParamsSchema,
    result: tcodeMcpUiUnregisterAppToolsResultSchema,
  },
  [tcodeProtocolMethods.mcpUiClaimAppToolCall]: {
    params: tcodeMcpUiClaimAppToolCallParamsSchema,
    result: tcodeMcpUiAppToolAcceptedResultSchema,
  },
  [tcodeProtocolMethods.mcpUiResolveAppToolCall]: {
    params: tcodeMcpUiResolveAppToolCallParamsSchema,
    result: tcodeMcpUiAppToolAcceptedResultSchema,
  },
} as const satisfies Partial<
  Record<TCodeProtocolMethod, { params: z.ZodTypeAny; result: z.ZodTypeAny }>
>;

export type TCodeProtocolSessionMethodContract =
  (typeof tcodeProtocolSessionMethodContracts)[keyof typeof tcodeProtocolSessionMethodContracts];

/** 仅存储准备子进程的私有控制帧，原始路径不进入业务事件或遥测。 */
export const tcodeStoragePreparationFrameSchema = z.discriminatedUnion("method", [
  z
    .object({
      method: z.literal("startup/storagePath"),
      params: z.object({ path: z.string().min(1).max(32768) }).strict(),
    })
    .strict(),
  z
    .object({ method: z.literal("startup/storagePrepared"), params: z.object({}).strict() })
    .strict(),
  z
    .object({ method: z.literal("startup/storageState"), params: tcodeStorageStartupStateSchema })
    .strict(),
]);
export const tcodeStoragePathReadySchema = z
  .object({ method: z.literal("startup/storagePathReady"), reuse: z.boolean().optional() })
  .strict();
export * from "../localTtft.js";

// 桌面本地 TTFT 的严格事实合同；检查点不能替代实际内容帧。
export { localTtftFactsSchema } from "../localTtft.js";
