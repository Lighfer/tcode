import { z } from "zod";

/** 项目名上限，按 Unicode 码点计；Host 截断与协议校验使用同一口径。 */
export const COMMAND_CONTEXT_PROJECT_NAME_MAX_LENGTH = 200;

/**
 * Host 为会话命令附带的归属上下文。
 *
 * 只由 Host 项目存储产生：Host 转发命令前会丢弃调用方自带的 `context`，再写入自己查到的值。
 * CLI 仅把项目名用于 Hub 受管模型的请求头，不据此决定目录范围或权限。
 * 字段全部可选，缺省表示会话没有所属项目；对象不严格校验，后续新增字段不会让当前 CLI 拒绝命令。
 */
export const commandContextSchema = z.object({
  projectName: z
    .string()
    .min(1)
    .refine((name) => countCodePoints(name) <= COMMAND_CONTEXT_PROJECT_NAME_MAX_LENGTH, {
      message: `projectName must be at most ${COMMAND_CONTEXT_PROJECT_NAME_MAX_LENGTH} characters`,
    })
    .optional(),
});
export type CommandContext = z.infer<typeof commandContextSchema>;

/**
 * 把项目存储里的名称整理成可写入信封的值：去掉首尾空白，超出上限时按码点截断。
 * 去空白后为空返回 undefined（等同没有项目）。截断按码点而不是 UTF-16 码元，避免劈开代理对。
 */
export function normalizeCommandContextProjectName(rawName: string): string | undefined {
  const name = rawName.trim();
  if (name.length === 0) return undefined;
  if (countCodePoints(name) <= COMMAND_CONTEXT_PROJECT_NAME_MAX_LENGTH) return name;
  return Array.from(name).slice(0, COMMAND_CONTEXT_PROJECT_NAME_MAX_LENGTH).join("");
}

function countCodePoints(value: string): number {
  let count = 0;
  for (const _codePoint of value) count += 1;
  return count;
}
