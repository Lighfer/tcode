// ============================================================
// Bash Tool Handler
// ============================================================

import { createBashInputJsonSchema, createBashTimeoutBudgetResolver } from "./bash-schema.js";
import { matchDangerousCommand } from "./guarded/command.js";
import { analyzeCmdCommand } from "./guarded/cmd.js";
import { analyzeBashCommand, directAdbWord } from "./bash-command-parser.js";
import {
  BashInputSchema,
  BashInputJsonSchema,
  BashOutputJsonSchema,
  BashOutputSchema,
  CoreErrorType,
  createCoreError,
  type BashInput,
  type BashOutput,
  type BackgroundExecutionStartResult,
  type CommandCategory,
  type CommandExecutionSpanWriter,
  type CommandShellKind,
  type ExecutionResult,
  type ExecutionRequest,
  type ExecutionRunOptions,
  type ExecutionShellSelection,
  type TraceContext,
} from "@tcode/contracts";
import {
  shouldInjectEmbeddedSearchBashPrelude,
  supportsEmbeddedSearchShellSelection,
} from "../../embedded-search/shell.js";
import {
  logBashProcessExited,
  logBashProcessStarted,
  type BashProcessLogState,
} from "./bash-process-log.js";
import type {
  ToolEntry,
  ToolExecutionContext,
  ToolHandler,
  ToolRuntimePermissionCapability,
  ToolRuntimePermissionCapabilityContext,
} from "../types.js";
import { resolveToolWorkingDirectory } from "../path-policy.js";
import { decideBashCwdPolicy } from "./bash-cwd-policy.js";
import { analysisContainsDirectoryChange } from "./bash-git-runtime-safety.js";
export {
  getBashActivityDescription,
  getBashAutoClassifierInput,
  getBashDescription,
  getBashToolUseSummary,
  getBashUserFacingName,
} from "./bash-metadata.js";
import { readStringProperty } from "./bash-metadata.js";
import { createBashSessionEnv } from "./bash-session-env.js";
import { emitProgressEvent } from "./bash-progress.js";
import { normalizeWindowsNullRedirections } from "./windows-null-redirection.js";
import {
  formatBashModelContent,
  formatPersistedBashModelContent,
  isBashModelContentBounded,
} from "./bash-model-content.js";

/** session shell selection 尚未初始化时 guarded matcher 采用的文法；与 readonly 判定的假设一致。 */
const GUARDED_DEFAULT_DIALECT: ExecutionShellSelection["dialect"] = "posix";
import { createBashProviderDescription } from "./bash-prompt.js";
import {
  createBashBackgroundPerformanceTelemetry,
  createEmptyBashPerformanceTelemetry,
  toBashOutput,
  type BashProgressTiming,
} from "./bash-output.js";
import {
  attachToolExecutionTelemetry,
  classifyCommand,
  classifySafeCommandIdentity,
} from "./tool-perf.js";
import { applyBashReadFileStateEffects } from "./bash-read-file-state.js";
import {
  prepareBashPermissionMatcherForCommand,
  isBashReadOnlyCommand,
  isRuntimeReadOnlyBashCommand,
  validateBashForegroundSleep,
  type BashPermissionMatcher,
} from "./bash-semantics.js";
import { isBashAutoBackgroundEligible } from "./bash-background-policy.js";
import { supportsBashBackgroundLifecycle } from "./bash-background-lifecycle.js";
import { resolveBashPermissionRulePolicy } from "./bash-command-permission-policy.js";
import { isCmdShellReadOnlyCommand } from "./bash-cmd-readonly-policy.js";
import {
  DEFAULT_BASH_TIMEOUT_POLICY,
  resolveBashTimeoutMs,
  type BashTimeoutPolicy,
} from "../bash-timeout-policy.js";

const MAX_INLINE_OUTPUT_BYTES = 30_000;
const BASH_PROVIDER_DESCRIPTION = createBashProviderDescription({
  defaultTimeoutMs: DEFAULT_BASH_TIMEOUT_POLICY.defaultTimeoutMs,
  maxTimeoutMs: DEFAULT_BASH_TIMEOUT_POLICY.maxTimeoutMs,
});

export function getBashPrompt(
  timeoutPolicy: BashTimeoutPolicy = DEFAULT_BASH_TIMEOUT_POLICY,
): string {
  return createBashProviderDescription({
    defaultTimeoutMs: timeoutPolicy.defaultTimeoutMs,
    maxTimeoutMs: timeoutPolicy.maxTimeoutMs,
  });
}

export function isBashInputReadOnly(input: unknown): boolean {
  const command = readStringProperty(input, "command");
  return command ? isBashReadOnlyCommand(command) : false;
}

export function isBashInputConcurrencySafe(input: unknown): boolean {
  return isBashInputReadOnly(input);
}

export function checkBashInputPermissions(input: unknown): { behavior: "allow" } | undefined {
  return resolveBashPermissionCapability(input) ? { behavior: "allow" } : undefined;
}

export function prepareBashPermissionMatcher(input: unknown): BashPermissionMatcher | undefined {
  const command = readStringProperty(input, "command");
  return command === undefined ? undefined : prepareBashPermissionMatcherForCommand(command);
}

export function resolveBashPermissionCapability(
  input: unknown,
  context?: ToolRuntimePermissionCapabilityContext,
): ToolRuntimePermissionCapability | undefined {
  const command = readStringProperty(input, "command");
  if (command && context?.mode === "guarded") {
    // selection 缺失是基础设施状态而非语法边界；与下方 isRuntimeReadOnlyBashCommand 一致按 POSIX
    // 文法匹配，避免 guarded 在 selection 尚未初始化时静默退回 YOLO。显式 legacy-shell 仍 unsupported。
    const match = matchDangerousCommand(
      command,
      context.bashShellSelection?.dialect ?? GUARDED_DEFAULT_DIALECT,
    );
    if (match.status === "matched") return { userApprovalRule: match.ruleId };
  }
  // Bash 会把 # 后的 CMD 命令当注释；异构 shell 不能用 Bash AST 证明整条命令只读。
  // 实际经 cmd.exe 执行时改按 CMD 语法做保守判定，其余（如 POSIX 的 legacy-shell）仍不给只读。
  const dialect = context?.bashShellSelection?.dialect;
  if (dialect === "cmd" || dialect === "legacy-shell") {
    if (!command || !isCmdShellReadOnlyCommand(command, context)) return undefined;
  } else if (!command || !isRuntimeReadOnlyBashCommand(command, context)) return undefined;
  return {
    destructive: false,
    needsApproval: false,
    readOnly: true,
    riskLevel: "low" as const,
    sideEffectScope: "none" as const,
    permission: {
      needsApproval: false,
      riskLevel: "low" as const,
      sideEffectScope: "none" as const,
    },
  };
}

export const bashHandler: ToolHandler = (input, context) =>
  executeBashHandler(input, context, DEFAULT_BASH_TIMEOUT_POLICY);

function createBashHandler(timeoutPolicy: BashTimeoutPolicy): ToolHandler {
  return (input, context) => executeBashHandler(input, context, timeoutPolicy);
}

async function executeBashHandler(
  input: unknown,
  context: ToolExecutionContext,
  timeoutPolicy: BashTimeoutPolicy,
): Promise<BashOutput> {
  const parsed = BashInputSchema.parse(input) as BashInput;
  parsed.command = normalizeWindowsNullRedirections(
    parsed.command,
    context.bashShellSelection?.dialect,
  );
  const executionPort = context.executionPort;

  if (!executionPort) {
    throw createCoreError(
      CoreErrorType.ConfigurationError,
      "ExecutionPort is not configured for Bash tool",
      {
        context: {
          toolCallId: context.toolCallId,
          toolName: "Bash",
        },
        recoverable: false,
      },
    );
  }

  if (parsed.command.trim().length === 0) {
    const commandTelemetry = startBashCommandTelemetry(parsed, context);
    commandTelemetry?.finishCompleted();
    return emptyBashOutput(parsed);
  }

  const request = createExecutionRequest(parsed, context, timeoutPolicy);
  if (request.command.mode === "shell") {
    request.command.command = await prepareAdbCommand(parsed.command, context, request.cwd!);
  }
  const progressTiming: BashProgressTiming = {};
  const commandTelemetry = startBashCommandTelemetry(parsed, context);
  const processLog: BashProcessLogState = {
    runInBackground: parsed.run_in_background === true,
    startedLogged: false,
  };
  const runOptions = createExecutionRunOptions(
    context,
    progressTiming,
    commandTelemetry,
    processLog,
  );
  // 后台命令完成后 runTaskNotificationBatch 会另起一轮通知 turn，该 turn 不带
  // turnExecutionModel，闲时 turn 结束/失败后就会落到用户自己的套餐上跑完整 agent loop。
  // 与 subagent runner 的 BACKGROUND_UNAVAILABLE 对称：闲时 turn 拒绝显式后台，也关闭超时自动转后台。
  const backgroundDisabled = context.offPeakTurn === true;
  if (parsed.run_in_background && backgroundDisabled) {
    throw createCoreError(
      CoreErrorType.ToolExecutionFailed,
      "Idle-time tasks do not support background commands. Run this command in the foreground without run_in_background.",
      {
        context: {
          toolCallId: context.toolCallId,
          toolName: "Bash",
        },
        recoverable: true,
      },
    );
  }
  const eligibleForAutoBackground = !backgroundDisabled && isBashAutoBackgroundEligible(parsed);
  const backgroundLifecyclePort = supportsBashBackgroundLifecycle(executionPort)
    ? executionPort
    : undefined;

  if (parsed.run_in_background && !backgroundLifecyclePort) {
    throw createCoreError(
      CoreErrorType.ConfigurationError,
      "ExecutionPort does not support the Bash background lifecycle",
      {
        context: {
          toolCallId: context.toolCallId,
          toolName: "Bash",
        },
        recoverable: false,
      },
    );
  }

  const runCommand = async () =>
    parsed.run_in_background && backgroundLifecyclePort
      ? backgroundLifecyclePort.runBashWithBackgroundLifecycle(
          request,
          { mode: "explicit" },
          runOptions,
        )
      : eligibleForAutoBackground && backgroundLifecyclePort
        ? backgroundLifecyclePort.runBashWithBackgroundLifecycle(
            request,
            { mode: "auto_on_timeout" },
            runOptions,
          )
        : {
            kind: "foreground" as const,
            result: await executionPort.run(request, runOptions),
          };
  const runResult = commandTelemetry
    ? await commandTelemetry.run(async () => {
        const observed = await runCommand();
        if (observed.kind === "backgrounded") {
          commandTelemetry.finishBackgrounded();
        } else {
          finishBashCommandTelemetry(commandTelemetry, observed.result);
        }
        return observed;
      })
    : await runCommand();

  if (runResult.kind === "backgrounded") {
    // explicit 模式下适配器在 started 事件里就提交后台，之后的事件（含这次 started）都不再转发；
    // 启动日志在这里用 task.pid 补写。auto_on_timeout 已在前台阶段收到 started，不会重复写。
    logBashProcessStarted(context, processLog, runResult.task.pid);
    const timedOutAfterMs =
      !parsed.run_in_background && eligibleForAutoBackground ? request.timeoutMs : undefined;
    return toBackgroundedBashOutput(runResult.task, parsed, context, {
      timedOutAfterMs,
      sessionCwd: request.cwd,
    });
  }

  const result = runResult.result;
  logBashProcessExited(context, result);
  const cwdDecision = decideBashCwdPolicy({
    status: result.status,
    exitCode: result.exitCode,
    resolvedCwd: result.resolvedCwd,
    workspaceRoot: context.workspaceRoot,
    runtimeScope: context.runtimeScope,
  });
  if (cwdDecision.nextWorkingDirectory) {
    // 主线程 Bash 成功后会保留项目内 cwd；
    // 离开项目边界时 reset 回原始工作区，并把 reset 文案放进 Bash stderr。
    await context.setWorkingDirectory?.(cwdDecision.nextWorkingDirectory);
  }
  const output = await toBashOutput(result, parsed, context, {
    progressTiming,
    stderrSuffix: cwdDecision.stderrSuffix,
    timeoutMs: request.timeoutMs,
  });
  await applyBashReadFileStateEffects({
    command: parsed.command,
    context,
    output,
    result,
  });
  return output;
}

function emptyBashOutput(input: BashInput): BashOutput {
  return attachToolExecutionTelemetry(
    {
      stdout: "",
      stderr: "",
      interrupted: false,
      isImage: false,
      noOutputExpected: false,
      status: "completed",
      dangerouslyDisableSandbox: input.dangerouslyDisableSandbox,
    },
    createEmptyBashPerformanceTelemetry(input),
  );
}

function toBackgroundedBashOutput(
  task: BackgroundExecutionStartResult,
  input: BashInput,
  context: ToolExecutionContext,
  { timedOutAfterMs, sessionCwd }: { timedOutAfterMs?: number; sessionCwd?: string },
): BashOutput {
  // 后台命令结束时不写回会话 cwd；命令会改目录时记下这次执行的 cwd，模型文案据此说明它不变。
  const changesDirectory =
    sessionCwd !== undefined &&
    analysisContainsDirectoryChange(analyzeBashCommand(input.command).commands);
  return attachToolExecutionTelemetry(
    {
      stdout: "",
      stderr: "",
      interrupted: false,
      status: "backgrounded",
      backgroundTaskId: task.taskId,
      ...(timedOutAfterMs !== undefined && timedOutAfterMs > 0 ? { timedOutAfterMs } : {}),
      ...(changesDirectory ? { backgroundSessionCwd: sessionCwd } : {}),
      ...(context.syncSubagent ? { backgroundInSyncSubagent: true } : {}),
      rawOutputPath: task.outputPath,
      persistedOutputPath: task.outputPath,
      stdoutPersistedOutputPath: task.stdoutPersistedOutputPath,
      stderrPersistedOutputPath: task.stderrPersistedOutputPath,
      dangerouslyDisableSandbox: input.dangerouslyDisableSandbox,
    },
    createBashBackgroundPerformanceTelemetry(input),
  );
}

function createExecutionRunOptions(
  context: ToolExecutionContext,
  progressTiming?: BashProgressTiming,
  telemetry?: CommandExecutionSpanWriter,
  processLog?: BashProcessLogState,
): ExecutionRunOptions {
  return {
    signal: context.abortSignal,
    onEvent: async (event) => {
      if (event.type === "started") {
        if (processLog) logBashProcessStarted(context, processLog, event.pid);
        return;
      }
      if (event.type !== "progress") return;
      if (
        progressTiming &&
        progressTiming.firstOutputMs === undefined &&
        event.stdoutBytes + event.stderrBytes > 0
      ) {
        progressTiming.firstOutputMs = Math.max(0, Math.round(event.elapsedMs));
        telemetry?.markFirstOutput();
      }
      await emitProgressEvent(event, context);
    },
  };
}

function startBashCommandTelemetry(
  input: BashInput,
  context: ToolExecutionContext,
): CommandExecutionSpanWriter | undefined {
  const identity = classifySafeCommandIdentity(input.command);
  return context.telemetry?.startCommand({
    category: commandCategory(input.command),
    commandCount: identity.count ?? 0,
    safeName: identity.name ?? "other",
    sandboxed: input.dangerouslyDisableSandbox !== true,
    shellKind: commandShellKind(context.bashShellSelection),
  });
}

function finishBashCommandTelemetry(
  telemetry: CommandExecutionSpanWriter | undefined,
  result: ExecutionResult,
): void {
  if (!telemetry) return;
  if (result.exitCode !== undefined) telemetry.setExitCode(result.exitCode);
  if (result.signal) telemetry.setSignal(result.signal);
  telemetry.setOutputBytes(result.stdout.bytes + result.stderr.bytes);
  telemetry.setTimedOut(result.timedOut);

  if (result.timedOut) {
    telemetry.markTerminationRequested("timeout");
    telemetry.finishFailed("timeout", "timeout", result.error);
  } else if (result.cancelled) {
    telemetry.markTerminationRequested("cancelled");
    telemetry.finishCancelled("abort_signal");
  } else if (result.status === "spawn_error") {
    telemetry.finishFailed("spawn", "configuration", result.error);
  } else if (result.status === "failed" && result.error) {
    // 非零退出码是命令事实（例如 grep 未匹配），不等同于执行框架失败。
    // 只有 Adapter 明确提供结构化 failure 时才污染 command failure rate。
    telemetry.finishFailed("execute", "internal", result.error);
  } else {
    telemetry.finishCompleted();
  }
}

function commandCategory(command: string): CommandCategory {
  switch (classifyCommand(command)) {
    case "git":
      return "git";
    case "package":
      return "package_manager";
    case "build":
      return "build";
    case "test":
      return "test";
    case "network":
      return "network";
    default:
      return "shell";
  }
}

function commandShellKind(
  selection: ToolExecutionContext["bashShellSelection"],
): CommandShellKind | undefined {
  const displayName = selection?.display.name.toLowerCase();
  if (displayName?.includes("powershell")) return "powershell";
  if (displayName?.includes("zsh")) return "zsh";
  if (displayName?.includes("bash")) return "bash";
  if (selection?.dialect === "cmd") return "cmd";
  if (selection?.dialect === "posix") return "sh";
  return selection ? "other" : undefined;
}

function createExecutionRequest(
  input: BashInput,
  context: ToolExecutionContext,
  timeoutPolicy: BashTimeoutPolicy,
): ExecutionRequest {
  const shellSelection = context.bashShellSelection;
  const bashPrelude =
    shouldInjectEmbeddedSearchBashPrelude() &&
    context.embeddedSearch?.enabled === true &&
    context.embeddedSearch.backend &&
    supportsEmbeddedSearchShellSelection(shellSelection)
      ? {
          kind: "embedded-search" as const,
          backend: context.embeddedSearch.backend,
          ...(context.embeddedSearch.findAndGrepEnabled === false
            ? { findAndGrepEnabled: false }
            : {}),
        }
      : undefined;
  return {
    command: {
      mode: "shell",
      command: input.command,
      shellProfile: "posix-bash",
      ...(shellSelection ? { shellOverride: shellSelection } : {}),
    },
    cwd: resolveToolWorkingDirectory(undefined, {
      operation: "execute",
      workingDirectory: context.workingDirectory,
      workspaceRoot: context.workspaceRoot,
    }),
    ...(bashPrelude ? { bashPrelude } : {}),
    // 命令解析已不执行脚本，批准后的 Bash 成为会话环境注入的唯一执行入口。
    env: { set: createBashSessionEnv(context) },
    captureCwdAfterSuccess: input.run_in_background ? undefined : true,
    timeoutMs: resolveBashTimeoutMs(input.timeout, timeoutPolicy),
    // 输出文件的字节上限由执行适配器统一决定（见 adapters 的 bash-output-limit.spec.md），
    // 这里不再自带数值，避免与适配器各写一份。
    outputLimit: {
      maxInlineBytes: MAX_INLINE_OUTPUT_BYTES,
      maxBufferBytes: MAX_INLINE_OUTPUT_BYTES,
      persistOutput: input.run_in_background ? "always" : "on_truncate",
    },
    sandbox: {
      enabled: !input.dangerouslyDisableSandbox,
      dangerouslyDisableSandbox: input.dangerouslyDisableSandbox,
    },
    trace: {
      traceId: context.traceId,
      spanId: context.spanId,
      parentSpanId: context.parentSpanId,
      sessionId: context.sessionId,
      turnId: context.turnId,
      attributes: {
        toolCallId: context.toolCallId,
        toolName: "Bash",
      },
    } as unknown as TraceContext,
  };
}

async function prepareAdbCommand(
  command: string,
  context: ToolExecutionContext,
  cwd: string,
): Promise<string> {
  const dialect = context.bashShellSelection?.dialect ?? GUARDED_DEFAULT_DIALECT;
  // legacy-shell 只在 POSIX 找不到 bash/zsh 时回落 /bin/sh，Windows 不再产出，只按 POSIX 语法识别。
  // 曾额外用 CMD 解析器分析同一命令：CMD 不认 POSIX 单引号和 heredoc，会把文本里的 adb 当命令改写。
  const cmd = dialect === "cmd";
  const windows = cmd || dialect === "git-bash";
  const invocations = cmd
    ? analyzeCmdCommand(command).commands
    : analyzeBashCommand(command).commands.map((invocation) => invocation.words);
  const replacements = new Map<number, { end: number; text: string }>();
  for (const words of invocations) {
    const word = directAdbWord(words, windows, cmd, command);
    if (!word || replacements.has(word.start)) continue;
    const resolve = context.executionPort?.resolveAdbExecutable;
    if (!resolve)
      throw createCoreError(
        CoreErrorType.ConfigurationError,
        "Execution adapter cannot resolve adb safely",
      );
    const result = await resolve.call(context.executionPort, {
      file: word.value,
      cwd,
      workspaceRoot: context.workspaceRoot,
    });
    if (result.status !== "resolved")
      throw createCoreError(
        result.status === "workspace"
          ? CoreErrorType.PermissionDenied
          : CoreErrorType.ConfigurationError,
        result.status === "workspace"
          ? "Workspace-controlled adb execution is blocked. Use an installed SDK outside the workspace."
          : "adb was not found outside the workspace. Configure Android SDK/PATH or use an installed SDK absolute path.",
        {
          context: {
            reason: result.status === "workspace" ? "workspace-adb-blocked" : "adb-not-found",
          },
          recoverable: true,
        },
      );
    // 原禁令按名称误伤合法 SDK；校验后固定到真实绝对路径，避免 Shell 再查找时执行项目里的 adb。
    if (cmd && /[%!"\r\n]/.test(result.path)) {
      throw createCoreError(
        CoreErrorType.ConfigurationError,
        "adb path cannot be safely quoted for CMD",
      );
    }
    const path = dialect === "git-bash" ? result.path.replaceAll("\\", "/") : result.path;
    const text = cmd ? `"${path}"` : `'${path.replaceAll("'", "'\\''")}'`;
    replacements.set(word.start, { end: word.end, text });
  }
  for (const [start, item] of [...replacements].sort(([a], [b]) => b - a)) {
    command = command.slice(0, start) + item.text + command.slice(item.end);
  }
  return command;
}

export const bashToolEntry: ToolEntry = {
  capability: "Execute platform shell commands through the execution adapter",
  metadata: {
    name: "Bash",
    description: BASH_PROVIDER_DESCRIPTION,
    readOnly: false,
    destructive: false,
    concurrentSafe: false,
    timeoutMs: DEFAULT_BASH_TIMEOUT_POLICY.defaultTimeoutMs,
    maxOutputBytes: 10_000_000,
    sideEffectScope: "system",
    riskLevel: "high",
    needsApproval: true,
  },
  formatModelContent: formatBashModelContent,
  isModelContentBounded: isBashModelContentBounded,
  formatPersistedModelContent: formatPersistedBashModelContent,
  handler: bashHandler,
  validateInput: validateBashForegroundSleep,
  resolveTimeoutBudgetMs: createBashTimeoutBudgetResolver(DEFAULT_BASH_TIMEOUT_POLICY),
  resolvePermissionCapability: resolveBashPermissionCapability,
  resolvePermissionRulePolicy: resolveBashPermissionRulePolicy,
  inputSchema: BashInputJsonSchema,
  outputSchema: BashOutputJsonSchema,
  runtimeInputSchema: BashInputSchema,
  runtimeOutputSchema: BashOutputSchema,
  permission: {
    permission: "bash",
    reason: "Bash can run subprocesses and may affect workspace, git, network, or system state",
    riskLevel: "high",
    sideEffectScope: "system",
    needsApproval: true,
    patternSources: ["command"],
    alwaysAllowPatternSources: ["command"],
    denyPriority: "beforeAsk",
  },
  resultBudget: {
    maxInlineBytes: MAX_INLINE_OUTPUT_BYTES,
    maxModelBytes: 30_000,
    strategy: "artifact",
    preview: {
      maxBytes: 30_000,
      direction: "tail",
    },
    artifact: {
      enabled: true,
      retention: "session",
    },
  },
  timeout: {
    defaultMs: DEFAULT_BASH_TIMEOUT_POLICY.defaultTimeoutMs,
    maxMs: DEFAULT_BASH_TIMEOUT_POLICY.maxTimeoutMs,
    allowCallOverride: true,
    cleanupGraceMs: 6_000,
  },
  cancellation: {
    supported: true,
    cleanup: "bestEffort",
    userVisibleMessage: "Bash was cancelled and the child process was asked to stop",
  },
  trace: {
    required: true,
    propagateToAdapters: true,
    recordInput: "summary",
    recordOutput: "summary",
  },
};

export function createBashToolEntry(
  options: {
    bashTimeoutPolicy?: BashTimeoutPolicy;
    embeddedSearchEnabled?: boolean;
  } = {},
): ToolEntry {
  const timeoutPolicy = options.bashTimeoutPolicy ?? DEFAULT_BASH_TIMEOUT_POLICY;
  return {
    ...bashToolEntry,
    handler: createBashHandler(timeoutPolicy),
    inputSchema: createBashInputJsonSchema(timeoutPolicy),
    resolveTimeoutBudgetMs: createBashTimeoutBudgetResolver(timeoutPolicy),
    metadata: {
      ...bashToolEntry.metadata,
      description: createBashProviderDescription({
        defaultTimeoutMs: timeoutPolicy.defaultTimeoutMs,
        embeddedSearchEnabled: options.embeddedSearchEnabled,
        maxTimeoutMs: timeoutPolicy.maxTimeoutMs,
      }),
      timeoutMs: timeoutPolicy.defaultTimeoutMs,
    },
    timeout: {
      defaultMs: timeoutPolicy.defaultTimeoutMs,
      maxMs: timeoutPolicy.maxTimeoutMs,
      allowCallOverride: true,
      cleanupGraceMs: 6_000,
    },
  };
}
