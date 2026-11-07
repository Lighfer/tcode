/**
 * 主进程日志参数的文本化。
 *
 * Error 的 message、stack 是不可枚举属性，直接 JSON.stringify 只会得到 "{}"，
 * 日志里就看不到失败原因。这里把 Error 展开成 name / message / stack / cause 再写盘。
 * 该模块不带任何副作用（不创建日志目录），便于单独测试。
 */

/** 序列化时把 Error 展开成可读对象；自定义的可枚举字段（如 code、errno）一并保留。 */
function expandError(error: Error): Record<string, unknown> {
  return {
    ...error,
    name: error.name,
    message: error.message,
    stack: error.stack,
    ...(error.cause !== undefined ? { cause: error.cause } : {}),
  };
}

function errorAwareReplacer(_key: string, value: unknown): unknown {
  return value instanceof Error ? expandError(value) : value;
}

/** 顶层 Error 直接写 stack，多行更易读；有 cause 时追加原因链。 */
function formatTopLevelError(error: Error): string {
  const head = error.stack?.trim() ? error.stack : `${error.name}: ${error.message}`;
  const extraFields = Object.keys(error).length > 0 ? ` ${safeStringify({ ...error })}` : "";
  const cause = error.cause !== undefined ? `\nCaused by: ${formatLogArgument(error.cause)}` : "";
  return `${head}${extraFields}${cause}`;
}

function safeStringify(value: unknown): string {
  try {
    const json = JSON.stringify(value, errorAwareReplacer);
    return json === undefined ? String(value) : json;
  } catch (error) {
    // 循环引用、BigInt 等无法 JSON 化的参数不能让日志写入失败，也要说明原因而不是静默丢弃。
    const reason = error instanceof Error ? error.message : String(error);
    return `[日志参数无法序列化: ${reason.split("\n")[0]}]`;
  }
}

/** 把单个日志参数转成文本；字符串原样输出。 */
export function formatLogArgument(argument: unknown): string {
  if (typeof argument === "string") {
    return argument;
  }
  if (argument instanceof Error) {
    return formatTopLevelError(argument);
  }
  return safeStringify(argument);
}
