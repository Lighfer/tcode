import { randomUUID } from "node:crypto";
import { createConnection } from "node:net";
import type { NodeReplRequestMeta, NodeReplSession } from "@tcode/core/repl";
import type { CallToolResult } from "@modelcontextprotocol/server";

export const NODE_REPL_CUA_BRIDGE_SYMBOL = Symbol.for("tcode.node-repl.computer-use-bridge");
export const CUA_UNAVAILABLE_IN_SUBAGENT_MESSAGE = "Computer Use is not available in subagent";
const MAX_RESPONSE_BYTES = 32 * 1024 * 1024;

export interface ActiveCuaNodeReplCall {
  generation: number;
  requestMeta: NodeReplRequestMeta;
  signal: AbortSignal;
}

/** Worker 连 CUA broker 用的地址和本次调用的 token（由主线程账本签发）。 */
export interface NodeReplCuaBrokerConnection {
  socketPath: string;
  token: string;
}

export interface ComputerUseRuntimeBridge {
  /** 私有 capability 请求；这里不是 MCP tool 调用，MCP 只承载外层 node_repl。 */
  call(method: string, input: unknown): Promise<CallToolResult>;
  assertAvailable(): void;
  documentationRoot: string;
}

/** 文本选择或粘贴未获确认时保留原回执，并让 SDK 按错误中断当前调用。 */
export function normalizeCuaActionResult(method: string, result: CallToolResult): CallToolResult {
  if ((method !== "select_text" && method !== "paste") || result.isError) return result;
  for (const block of result.content) {
    if (block.type !== "text") continue;
    let value: unknown;
    try {
      value = JSON.parse(block.text);
    } catch {
      continue;
    }
    if (!value || typeof value !== "object" || !("action_receipt" in value)) continue;
    const receipt = value.action_receipt;
    if (
      !receipt ||
      typeof receipt !== "object" ||
      !("action_sent" in receipt) ||
      receipt.action_sent !== true ||
      !("dispatch_status" in receipt) ||
      receipt.dispatch_status !== "possibly_sent" ||
      !("retry_action" in receipt) ||
      receipt.retry_action !== false ||
      (method === "select_text" &&
        (!("ax_error" in receipt) || typeof receipt.ax_error !== "string" || !receipt.ax_error))
    ) continue;
    const axError = "ax_error" in receipt && typeof receipt.ax_error === "string" ? receipt.ax_error : undefined;
    // 官方 SDK 读取扁平字段；保留完整原始回执，避免把可能已派发误标为未发送。
    return {
      ...result,
      isError: true,
      content: [
        { type: "text", text: `${method === "paste" ? "粘贴结果" : "文本选择"}未能确认，操作可能已发送；请先观察，不要自动重试。` },
        {
          type: "text",
          text: JSON.stringify({ action_sent: true, dispatch_status: "possibly_sent", retry_action: false, ...(axError ? { ax_error: axError } : {}) }),
        },
        ...result.content,
      ],
    };
  }
  return result;
}

export function createComputerUseBridgeGlobals(input: {
  broker?: NodeReplCuaBrokerConnection;
  generation: number;
  getActiveCall: () => ActiveCuaNodeReplCall | undefined;
  session: () => NodeReplSession;
  documentationRoot: string;
}): Record<PropertyKey, unknown> {
  const assertActive = (): ActiveCuaNodeReplCall => {
    const active = input.getActiveCall();
    if (!active || active.generation !== input.generation) {
      throw new Error("Computer Use runtime binding is stale after kernel reset");
    }
    return active;
  };
  const assertAvailable = (): ActiveCuaNodeReplCall => {
    const active = assertActive();
    if (active.requestMeta.runtime_scope === "subagent") {
      throw new Error(CUA_UNAVAILABLE_IN_SUBAGENT_MESSAGE);
    }
    if (!input.broker) {
      throw new Error("Computer Use is unavailable for this node_repl session");
    }
    return active;
  };

  const bridge: ComputerUseRuntimeBridge = {
    documentationRoot: input.documentationRoot,
    assertAvailable: () => {
      assertAvailable();
    },
    call: async (method, methodInput) => {
      const active = assertAvailable();
      // 只发方法与参数：会话信息由主线程 broker 按本次调用的账本条目构造，目标应用身份也由 broker
      // 记进账本（20-node-repl-call-ledger.md「CUA broker」）。修复原因：原来
      // 身份在这里记进 Worker 的运行状态，cell 能经 worker_threads 冒充 Worker 的结果消息伪造它。
      const result = await sendCuaBrokerRequest(
        input.broker!,
        { method, input: methodInput },
        active.signal,
      );
      assertActive();
      if (result.responseMeta) input.session().mergeResponseMeta(result.responseMeta);
      return normalizeCuaActionResult(method, result.result);
    },
  };

  return { [NODE_REPL_CUA_BRIDGE_SYMBOL]: bridge };
}

async function sendCuaBrokerRequest(
  broker: NodeReplCuaBrokerConnection,
  request: { method: string; input: unknown },
  signal: AbortSignal,
): Promise<{ result: CallToolResult; responseMeta?: Record<string, unknown> }> {
  const id = randomUUID();
  return await new Promise((resolve, reject) => {
    const socket = createConnection(broker.socketPath);
    let buffer = "";
    let settled = false;
    const finish = (error?: unknown, value?: { result: CallToolResult; responseMeta?: Record<string, unknown> }) => {
      if (settled) return;
      settled = true;
      signal.removeEventListener("abort", onAbort);
      socket.destroy();
      if (error) reject(error);
      else if (value) resolve(value);
      else reject(new Error("Computer Use broker returned no response"));
    };
    const onAbort = () => finish(signal.reason ?? new DOMException("aborted", "AbortError"));
    signal.addEventListener("abort", onAbort, { once: true });
    socket.once("connect", () => {
      socket.write(`${JSON.stringify({ id, token: broker.token, ...request })}\n`);
    });
    socket.on("data", (chunk) => {
      buffer += chunk.toString("utf8");
      if (Buffer.byteLength(buffer) > MAX_RESPONSE_BYTES) {
        finish(new Error("Computer Use broker response exceeded the 32 MiB limit"));
        return;
      }
      const newline = buffer.indexOf("\n");
      if (newline < 0) return;
      try {
        const payload = JSON.parse(buffer.slice(0, newline)) as {
          id?: unknown;
          ok?: unknown;
          error?: unknown;
          result?: CallToolResult;
          responseMeta?: Record<string, unknown>;
        };
        if (payload.id !== id) throw new Error("Computer Use broker response id mismatch");
        if (payload.ok !== true) throw new Error(typeof payload.error === "string" ? payload.error : "Computer Use broker failed");
        if (!payload.result) throw new Error("Computer Use broker returned no result");
        finish(undefined, { result: payload.result, responseMeta: payload.responseMeta });
      } catch (error) {
        finish(error);
      }
    });
    socket.once("error", finish);
    socket.once("close", () => {
      if (!settled) finish(new Error("Computer Use broker closed before returning a response"));
    });
    if (signal.aborted) onAbort();
  });
}
