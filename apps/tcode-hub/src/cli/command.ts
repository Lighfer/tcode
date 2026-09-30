import type { HubContext } from "../context.js";

/** 管理命令统一以「命令 子命令 参数」形式经容器内 CLI 调用，Hub 不提供管理 HTTP 接口。 */
export interface CliCommand {
  name: string;
  usage: string[];
  run(args: string[], hub: HubContext): Promise<void> | void;
}

export class CliUsageError extends Error {}

/** 预期内的操作失败（如发布文件校验不通过）：只输出原因，不附带用法与堆栈。 */
export class CliOperationError extends Error {}

export function requireArg(args: string[], index: number, label: string): string {
  const value = args[index];
  if (!value) throw new CliUsageError(`缺少参数: ${label}`);
  return value;
}

/** 解析 `--选项名 值` 形式的选项，其余参数按顺序作为位置参数；只接受白名单内的选项名。 */
export function parseFlags<const Name extends string>(
  args: string[],
  allowed: readonly Name[],
): { positionals: string[]; flags: Partial<Record<Name, string>> } {
  const positionals: string[] = [];
  const flags: Partial<Record<Name, string>> = {};
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]!;
    if (!arg.startsWith("--")) {
      positionals.push(arg);
      continue;
    }
    const name = arg.slice(2) as Name;
    if (!allowed.includes(name)) throw new CliUsageError(`未知选项: ${arg}`);
    const value = args[index + 1];
    if (value === undefined || value.startsWith("--"))
      throw new CliUsageError(`选项 ${arg} 缺少值`);
    flags[name] = value;
    index += 1;
  }
  return { positionals, flags };
}
