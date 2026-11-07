import type { Logger } from "@tcode/contracts";
import type { McpConnectionContext } from "./pool.js";
import { terminateMcpStdioProcessTree } from "./process-tree.js";
import { getStdioTransportPid } from "./stdio-transport-state.js";
import { ProcessTreeStdioClientTransport } from "./stdio-transport.js";

interface StdioProcessTreeCleanupInput {
  connectionContext: McpConnectionContext | undefined;
  logger: Logger | undefined;
  name: string;
  /** 上一次清理失败后的再次调用；此时根进程已经失去所有权，不能再用旧 pid 继续。 */
  retry: boolean;
  transport: object | undefined;
}

/**
 * 回收 stdio MCP 服务器的整棵进程树。
 *
 * 先结束 Job Object：它按进程归属回收，不依赖根进程是否还在，也不依赖父进程链，
 * 覆盖 `taskkill /T` 追不到的后代（根进程已退出、Git Bash 的孤儿子进程）。job 不可用时
 * transport 里没有它，随后的 taskkill 回退照常执行。
 *
 * 之后对仍持有 pid 的根进程执行 taskkill（带并发上限与重试，见 `process-tree.ts`）；
 * 每次失败尝试各记一条 warn，最终失败再记一条并向上抛出，由调用方保留重试所有权。
 * 重试调用时根进程已经消失则直接抛错，避免用复用的旧 pid 误杀其它进程。
 */
export async function terminateStdioTransportProcessTree(
  input: StdioProcessTreeCleanupInput,
): Promise<void> {
  const { connectionContext, logger, name, retry, transport } = input;
  if (transport instanceof ProcessTreeStdioClientTransport) {
    await transport.terminateWindowsJobObject();
  }

  const pid = getStdioTransportPid(transport);
  if (pid == null) {
    if (retry) throw new Error("MCP 进程树清理未完成且已失去根进程所有权，不能使用旧PID重试");
    return;
  }

  try {
    await terminateMcpStdioProcessTree(pid, {
      onAttemptFailed: (failure) => {
        // 最终失败由下面的 catch 记录；这里补上中间每次失败的状态与 taskkill 输出，
        // 之前 19 个 taskkill 同时失败时，日志里没有任何一条能说明原因。
        logger?.warn("MCP stdio process tree cleanup attempt failed", {
          ...connectionContext,
          attempt: failure.attempt,
          detail: failure.detail,
          elapsedMs: failure.elapsedMs,
          event: "mcp.stdio.process_tree_cleanup.attempt_failed",
          maxAttempts: failure.maxAttempts,
          mcpServerName: name,
          mcpTransportPid: pid,
          pid,
          // 日志上下文的 status 字段只接受连接状态枚举，taskkill 的状态（timeout、退出码、错误码）单独命名。
          taskkillStatus: failure.status,
        });
      },
    });
  } catch (error) {
    logger?.warn("MCP stdio process tree cleanup failed", {
      ...connectionContext,
      error: error instanceof Error ? error.message : String(error),
      event: "mcp.stdio.process_tree_cleanup.failed",
      mcpServerName: name,
      mcpTransportPid: pid,
      pid,
      status: "failed",
    });
    throw error;
  }
}
