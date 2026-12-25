import {
  selectGenUiModelContext,
  type GenUiModelContext,
  type GenUiScope,
  type GenUiStateEntry,
} from "@tcode/shared/gen-ui";

export interface GenUiContextServiceLike {
  listState(scope: GenUiScope): Promise<GenUiStateEntry[]>;
}

export interface GenUiContextLogger {
  warn(message: string, fields?: Record<string, unknown>): void;
}

export interface GenUiContextCollectionDeps {
  genUiService?: GenUiContextServiceLike;
  workspacePath: string;
  workspaceIdentity?: string;
  logger?: GenUiContextLogger;
}

/**
 * 读取当前会话的 Gen UI 模型状态并投影为有界上下文。
 * 服务不可用、调用失败或条目非法时返回空数组，由普通输入继续发送。
 */
export async function collectGenUiModelContext(
  deps: GenUiContextCollectionDeps & { sessionId: string },
): Promise<GenUiModelContext> {
  if (!deps.genUiService) return [];
  try {
    const entries = await deps.genUiService.listState({
      workspacePath: deps.workspacePath,
      ...(deps.workspaceIdentity ? { workspaceIdentity: deps.workspaceIdentity } : {}),
      sessionId: deps.sessionId,
    });
    return selectGenUiModelContext(entries);
  } catch (error) {
    deps.logger?.warn("[gen-ui] Widget context unavailable", {
      workspacePath: deps.workspacePath,
      sessionId: deps.sessionId,
      error: error instanceof Error ? error.message : String(error),
    });
    return [];
  }
}

/**
 * 在派发 sendText 前先写入空数组保证旧 Host 的显式空状态语义，
 * 再在会话固定时读取并填充 Gen UI 上下文；其他命令参数原样返回。
 */
export async function attachGenUiContextToSendArgs<T extends readonly unknown[]>(
  args: T,
  deps: GenUiContextCollectionDeps,
): Promise<T> {
  if (args[0] !== "sendText") return args;
  const payload =
    args[1] && typeof args[1] === "object" ? (args[1] as Record<string, unknown>) : {};
  const sessionId = typeof args[2] === "string" ? args[2] : undefined;
  const nextArgs = [...args] as unknown[];
  nextArgs[1] = { ...payload, genUiContext: [] };
  if (sessionId && typeof payload.text === "string") {
    const genUiContext = await collectGenUiModelContext({ ...deps, sessionId });
    nextArgs[1] = { ...payload, genUiContext };
  }
  return nextArgs as unknown as T;
}

/**
 * 编辑重跑前采集 Gen UI 上下文，并在异步读取后复核当前会话是否仍是发起编辑的会话。
 * sessionChanged 为 true 时调用方不得派发旧会话编辑。
 */
export async function resolveEditGenUiContext(
  input: GenUiContextCollectionDeps & {
    intentKind: string;
    sessionId: string;
    getLatestSessionId: () => string | undefined;
  },
): Promise<{ context: GenUiModelContext; sessionChanged: boolean }> {
  if (input.intentKind !== "sendText") {
    return { context: [], sessionChanged: false };
  }
  const context = await collectGenUiModelContext(input);
  return { context, sessionChanged: input.getLatestSessionId() !== input.sessionId };
}
