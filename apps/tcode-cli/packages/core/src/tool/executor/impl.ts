import type { CoreError, TraceContext, TurnId } from "@tcode/contracts";
import { CoreErrorType, createCoreError, createRootTraceContext } from "@tcode/contracts";
import { createDenyPermissionBroker } from "../../permission/broker.js";
import type { ToolSchedule } from "../scheduler.js";
import type {
  ExecutableToolCall,
  ToolBatchEvent,
  ToolEntry,
  ToolExecutionResult,
} from "../types.js";
import { withAppPanelPreapproval } from "./app-panel-preapproval.js";
import { BackgroundTaskTracker } from "./background-tasks.js";
import { executeToolBatch, executeToolSchedule } from "./batch-runner.js";
import { executeToolCall } from "./call-runner.js";
import { runPreToolUseHooks } from "./hook-flow.js";
import { resolveToolPermission } from "./permission-flow.js";
import type {
  AuthorizeAppToolOptions,
  ToolBatchExecuteOptions,
  ToolExecuteOptions,
  ToolExecutor,
  ToolExecutorDeps,
  ToolExecutorOptions,
} from "./types.js";
import { validateInput } from "./validation.js";

/** 工具执行唯一入口；权限、Hook、并发及读取状态共用同一依赖和会话边界。 */
export class ToolExecutorImpl implements ToolExecutor {
  /** 压缩恢复仅查询当前 Read 硬拒绝，不触发批准、Hook 或工具执行。 */
  areReadsDeniedWithoutPrompt(
    filePaths: readonly string[],
    traceContext: TraceContext,
  ): Promise<boolean[]> {
    return areReadsDeniedWithoutPrompt(this.deps, filePaths, traceContext);
  }
  private readonly deps: ToolExecutorDeps;
  private readonly backgroundTasks: BackgroundTaskTracker;
  /** 同一执行器只增的快照写入顺序，不随已读表清空而重置。 */
  private readFileStateSnapshotCount = 0;

  constructor(options: ToolExecutorOptions) {
    this.deps = {
      reviewPermission: options.reviewPermission,
      agentTelemetry: options.agentTelemetry,
      agentTelemetryActorKind: options.agentTelemetryActorKind,
      registry: options.registry,
      permissionService: options.permissionService,
      permissionBroker: options.permissionBroker ?? createDenyPermissionBroker(),
      emitEvent: options.emitEvent,
      enqueueBackgroundTaskNotification: options.enqueueBackgroundTaskNotification,
      shouldEnqueueBackgroundTaskNotification: options.shouldEnqueueBackgroundTaskNotification,
      sessionId: options.sessionId,
      runtimeIncarnationId: options.runtimeIncarnationId,
      turnId: options.turnId,
      defaultTimeoutMs: options.defaultTimeoutMs ?? 300000,
      permissionTimeoutMs: options.permissionTimeoutMs,
      logger: options.logger,
      backgroundTaskControlPort: options.backgroundTaskControlPort,
      executionPort: options.executionPort,
      browserControlPort: options.browserControlPort,
      browserDocumentationRoot: options.browserDocumentationRoot,
      fileSystemPort: options.fileSystemPort,
      httpClientPort: options.httpClientPort,
      imageProcessorPort: options.imageProcessorPort,
      pdfDocumentPort: options.pdfDocumentPort,
      model: options.model,
      embeddedSearchBackend: options.embeddedSearchBackend,
      nativeSearchEnhancementsEnabled: options.nativeSearchEnhancementsEnabled,
      webFetchPrivateNetworkEnabled: options.webFetchPrivateNetworkEnabled,
      skillPort: options.skillPort,
      subagentPort: options.subagentPort,
      coordinatorResponsePort: options.coordinatorResponsePort,
      workflowSubmitPort: options.workflowSubmitPort,
      workflowEscalatePort: options.workflowEscalatePort,
      webSearchBudget: options.webSearchBudget,
      artifactStore: options.artifactStore,
      sessionControl: options.sessionControl,
      automationPort: options.automationPort,
      offPeakPort: options.offPeakPort,
      topicResourcePort: options.topicResourcePort,
      pluginDiscoveryPort: options.pluginDiscoveryPort,
      sessionStore: options.sessionStore,
      getUnpersistedProjectId: options.getUnpersistedProjectId,
      sessionModePort: options.sessionModePort,
      workflowPort: options.workflowPort,
      dynamicWorkflowRunPort: options.dynamicWorkflowRunPort,
      dynamicWorkflowSnippetPort: options.dynamicWorkflowSnippetPort,
      modelCatalogPort: options.modelCatalogPort,
      runtimeTaskRegistry: options.runtimeTaskRegistry,
      readFileState: options.readFileState ?? new Map(),
      nextReadFileStateSnapshotIndex: () => this.readFileStateSnapshotCount++,
      hasLoadedSkill: options.hasLoadedSkill,
      getDynamicWorkflowToolSurfaceDeferral: options.getDynamicWorkflowToolSurfaceDeferral,
      mcpServerWaitPort: options.mcpServerWaitPort,
      describeUnavailableTool: options.describeUnavailableTool,
      resolveUnregisteredTool: options.resolveUnregisteredTool,
      subagentBackgroundBashMaxMs: options.subagentBackgroundBashMaxMs,
      bashShellSelection: options.bashShellSelection,
      getBashShellSelection: options.getBashShellSelection,
      getWorkingDirectory: options.getWorkingDirectory ?? (() => options.workingDirectory ?? "."),
      setWorkingDirectory: options.setWorkingDirectory,
      getWorkspaceRoot:
        options.getWorkspaceRoot ??
        (() =>
          options.workspaceRoot ??
          options.getWorkingDirectory?.() ??
          options.workingDirectory ??
          "."),
      getAdditionalDirectories: options.getAdditionalDirectories,
      workspaceIdentity: options.workspaceIdentity,
      workspaceKey: options.workspaceKey,
      remoteSessionId: options.remoteSessionId,
      clientMode: options.clientMode,
      deliveryKind: options.deliveryKind,
      getMemoryRoot: options.getMemoryRoot,
      runtimeScope: options.runtimeScope ?? "main",
      syncSubagent: options.syncSubagent,
      traceContext: options.traceContext,
      getMode: options.getMode ?? (() => options.mode ?? "build"),
      maxConcurrency: options.maxConcurrency ?? 10,
      hookRunner: options.hookRunner,
    };
    this.backgroundTasks = new BackgroundTaskTracker(this.deps);
  }

  async authorizeAppTool(
    toolCall: ExecutableToolCall,
    entry: ToolEntry,
    options?: AuthorizeAppToolOptions,
  ): Promise<unknown> {
    options?.signal?.throwIfAborted();
    const trace =
      options?.traceContext ??
      this.deps.traceContext ??
      createRootTraceContext({ sessionId: this.deps.sessionId });
    const mode = this.deps.getMode();
    // 失败一律抛带稳定 type 的 CoreError：宿主调用方（mcp/uiCallTool、plugins/mentionItems）按 type
    // 区分「被拒绝」与其他失败，不读错误文本。
    const invalid = validateInput(toolCall.input, entry);
    if (invalid) throw createAppToolAuthorizationError(CoreErrorType.InvalidInput, invalid.message);
    const hooks = await runPreToolUseHooks(
      this.deps,
      toolCall,
      toolCall.input,
      entry,
      mode,
      trace,
      options?.signal,
    );
    if (hooks.preventContinuation || hooks.permissionBehavior === "deny")
      throw createAppToolAuthorizationError(
        CoreErrorType.PermissionDenied,
        hooks.stopReason ?? "Tool denied by host hook",
      );
    const input = hooks.updatedInput ?? toolCall.input;
    const updatedInvalid = validateInput(input, entry);
    if (updatedInvalid)
      throw createAppToolAuthorizationError(CoreErrorType.InvalidInput, updatedInvalid.message);
    const decision = await resolveToolPermission(
      this.deps,
      toolCall,
      this.resolveAppPermissionEntry(entry, options),
      input,
      hooks,
      mode,
      trace,
      options?.signal,
      undefined,
      undefined,
      options?.model,
    );
    options?.signal?.throwIfAborted();
    if (!decision.allowed)
      throw createAppToolAuthorizationError(
        toCoreErrorType(decision.result.error?.type),
        decision.result.error?.message ?? "Tool denied by host policy",
      );
    return decision.executionInput;
  }

  /**
   * 页面调用的权限判定条目：MCP 侧已判定可预授权时，用“只读、无需确认”的派生条目替换模式默认判定的输入。
   * 独立计划模式开启时保持原条目，页面调用与模型调用一样按计划模式规则确认；
   * Hook、项目规则和会话规则仍在原权限链内先于模式默认判定生效。
   */
  private resolveAppPermissionEntry(
    entry: ToolEntry,
    options: AuthorizeAppToolOptions | undefined,
  ): ToolEntry {
    const reason = options?.appPanelPreapproval;
    if (!reason) return entry;

    if (this.deps.sessionModePort?.isPlanEnabled?.()) return entry;

    // 页面轮询属于高频调用，只写 debug，生产日志不落盘。
    this.deps.logger?.debug("MCP App 页面调用按预授权规则判定", {
      event: "tool.permission.app_panel_preapproved",
      module: "core.tool.executor",
      toolName: entry.metadata.name,
      reason,
    });
    return withAppPanelPreapproval(entry);
  }

  execute(
    toolCall: ExecutableToolCall,
    options?: ToolExecuteOptions,
  ): Promise<ToolExecutionResult> {
    return executeToolCall(this.deps, this.backgroundTasks, toolCall, options);
  }

  trackExternalBackgroundTask(
    toolCall: ExecutableToolCall,
    output: Record<string, unknown>,
    traceContext: TraceContext,
    turnId?: TurnId,
  ): Promise<void> {
    // 与 submit 路径同一个 tracker 实例、同一条 trackBackgroundTask：resume 重臂的行为
    // 按构造等于工具启动路径的行为，两条路径不可能漂移（见 ToolExecutor 接口注释）。
    return this.backgroundTasks.trackBackgroundTask(toolCall, output, traceContext, turnId);
  }

  executeBatch(
    toolCalls: ExecutableToolCall[],
    options?: ToolBatchExecuteOptions,
  ): Promise<ToolExecutionResult[]> {
    return executeToolBatch(
      this.deps,
      (toolCall, executeOptions) => {
        return this.execute(toolCall, executeOptions);
      },
      toolCalls,
      options,
    );
  }

  async *executeSchedule(
    toolCalls: ExecutableToolCall[],
    schedule: ToolSchedule,
    options?: ToolBatchExecuteOptions,
  ): AsyncGenerator<ToolBatchEvent, ToolExecutionResult[], void> {
    return yield* executeToolSchedule(
      this.deps,
      (batchToolCalls, batchOptions) => this.executeBatch(batchToolCalls, batchOptions),
      toolCalls,
      schedule,
      options,
    );
  }
}

export function createToolExecutor(options: ToolExecutorOptions): ToolExecutor {
  return new ToolExecutorImpl(options);
}

const CORE_ERROR_TYPES = new Set<string>(Object.values(CoreErrorType));

/** 执行器的拒绝结果带 CoreErrorType 字符串；不认识的类型按拒绝处理（fail closed）。 */
function toCoreErrorType(type: string | undefined): CoreErrorType {
  return type !== undefined && CORE_ERROR_TYPES.has(type)
    ? (type as CoreErrorType)
    : CoreErrorType.PermissionDenied;
}

function createAppToolAuthorizationError(type: CoreErrorType, message: string): CoreError {
  return createCoreError(type, message, { recoverable: true });
}

import { areReadsDeniedWithoutPrompt } from "./permission-static.js";
