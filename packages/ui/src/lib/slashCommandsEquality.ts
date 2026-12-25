import type { TCodeSlashCommand } from "@tcode/shared";

function normalizeSlashCommandSource(source: TCodeSlashCommand["source"]): "builtin" | "custom" {
  return source ?? "builtin";
}

/**
 * 判断两份 slash 命令目录内容是否等价。
 * 空目录或内容相同的目录不应替换数组引用，否则依赖目录数组的 effect 会把
 * “水合成功但目录仍为空”误判为目录变化并重复发起请求。
 */
export function areSlashCommandsEquivalent(
  current: readonly TCodeSlashCommand[],
  next: readonly TCodeSlashCommand[],
): boolean {
  if (current === next) return true;
  if (current.length !== next.length) return false;
  return current.every((command, index) => {
    const candidate = next[index];
    return (
      candidate !== undefined &&
      command.name === candidate.name &&
      command.description === candidate.description &&
      (command.inputHint ?? "") === (candidate.inputHint ?? "") &&
      normalizeSlashCommandSource(command.source) === normalizeSlashCommandSource(candidate.source)
    );
  });
}

/**
 * 同一代目录已经返回空 slash 命令时，后续因 configOptions 等目录数组变化而重跑
 * 的水合 effect 不应再次发起 RPC；作废换代（catalogVersion 变化）或目录重新变为
 * 非空后再次清空时才允许重新读取。
 */
export function shouldSkipEmptyCatalogHydration(input: {
  slashCommandCount: number;
  catalogVersion: number;
  emptyCatalogVersion: number | null;
}): boolean {
  return input.slashCommandCount === 0 && input.emptyCatalogVersion === input.catalogVersion;
}
