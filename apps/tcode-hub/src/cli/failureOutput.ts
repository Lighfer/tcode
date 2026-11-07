/**
 * 命令行执行失败时输出的文本。
 *
 * 默认只给一行原因：校验不通过等失败对管理员没有堆栈层面的可操作信息，
 * 几行内部调用栈反而盖住真正的原因。排查内部错误时由 `HUB_DEBUG=1` 在原因之后追加堆栈。
 *
 * @param error 命令执行中抛出的任意值
 * @param debug 是否附带调用堆栈
 */
export function describeCliFailure(error: unknown, debug: boolean): string {
  if (!(error instanceof Error)) return `[错误] 执行失败：${String(error)}`;

  const reason = error.message.trim() || error.name;
  const summary = `[错误] 执行失败：${reason}`;
  if (!debug || !error.stack) return summary;

  return `${summary}\n${error.stack}`;
}
