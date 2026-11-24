import { traceContextToLogContext, type ExecutionResult } from "@tcode/contracts";
import type { ToolExecutionContext } from "../types.js";

// 系统侧（任务管理器、Windows 资源耗尽事件）只认 pid；pid 与 toolCallId 同时落到 info 日志，
// 才能把占用内存的进程对回具体的工具调用。后台命令的结束日志由 background task tracking 写。
export interface BashProcessLogState {
  runInBackground: boolean;
  /** started 事件和转后台补写两条入口共用，保证每次调用只写一条启动日志。 */
  startedLogged: boolean;
}

export function logBashProcessStarted(
  context: ToolExecutionContext,
  state: BashProcessLogState,
  pid: number | undefined,
): void {
  if (state.startedLogged) return;
  state.startedLogged = true;
  context.logger?.info("Bash process started", {
    ...(context.traceContext ? traceContextToLogContext(context.traceContext) : {}),
    event: "tool.bash.process.started",
    module: "core.tool.bash",
    pid,
    runInBackground: state.runInBackground,
    toolCallId: context.toolCallId,
  });
}

export function logBashProcessExited(context: ToolExecutionContext, result: ExecutionResult): void {
  context.logger?.info("Bash process exited", {
    ...(context.traceContext ? traceContextToLogContext(context.traceContext) : {}),
    cancelled: result.cancelled,
    durationMs: result.durationMs,
    event: "tool.bash.process.exited",
    exitCode: result.exitCode,
    module: "core.tool.bash",
    pid: result.pid,
    signal: result.signal,
    executionStatus: result.status,
    timedOut: result.timedOut,
    toolCallId: context.toolCallId,
  });
}
