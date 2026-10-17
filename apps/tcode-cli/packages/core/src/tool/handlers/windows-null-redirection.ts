import { parse } from "unbash";
import { literalPosixWord } from "./guarded/word.js";

/** Git Bash 将 CMD 的 NUL 当成普通文件；只纠正 AST 中的字面目标，保留字符串与文档。 */
export function normalizeWindowsNullRedirections(
  command: string,
  dialect: string | undefined,
): string {
  if (dialect !== "git-bash" || !/nul/iu.test(command)) return command;
  let tree: unknown;
  try {
    tree = parse(command);
  } catch {
    return command;
  }
  const edits = new Map<number, number>();
  const visit = (value: unknown): void => {
    if (!value || typeof value !== "object") return;
    if (Array.isArray(value)) {
      for (const item of value) visit(item);
      return;
    }
    const node = value as Record<string, unknown>;
    if (Array.isArray(node.errors) && node.errors.length) return;
    if (Array.isArray(node.redirects))
      for (const value of node.redirects) {
        const redirect = value as {
          operator?: string;
          target?: { pos?: number; end?: number; text?: string; value?: string };
        };
        if (!redirect.operator || ["<<", "<<-", "<<<"].includes(redirect.operator)) continue;
        const target = redirect.target;
        visit(target);
        if (typeof target?.pos !== "number" || typeof target.end !== "number") continue;
        const text = command.slice(target.pos, target.end);
        const word = literalPosixWord(text, target.pos, target.end);
        // parser 的 target.text 会去掉引号，位置仍覆盖原词；比较解码值而非原文字节。
        if (word.value !== (target.value ?? target.text)) continue;
        if (!word.dynamic && /^(?:\.\/)?nul[.:]?$/iu.test(word.value))
          edits.set(target.pos, target.end);
      }
    // unbash 的 Word.parts 是惰性 getter，不在 Object.entries 中；显式读取才能覆盖子命令。
    if (typeof node.text === "string" && "parts" in node) visit(node.parts);
    for (const [key, child] of Object.entries(node))
      if (key !== "redirects" && key !== "parts") visit(child);
  };
  visit(tree);
  let result = command;
  for (const [start, end] of [...edits].sort((left, right) => right[0] - left[0]))
    result = result.slice(0, start) + "/dev/null" + result.slice(end);
  return result;
}
