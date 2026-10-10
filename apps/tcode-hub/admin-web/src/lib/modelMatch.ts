const metacharacters = new Set("\\^$.*+?()[]{}|");
/** 正则只在协议边界出现；用户选择的 ID 自动编码为字面精确匹配。 */
export function exactModelMatch(id: string): string {
  return [...id]
    .map((character) => (metacharacters.has(character) ? "\\" + character : character))
    .join("");
}
export function literalModelMatch(pattern: string): string | null {
  let result = "";
  for (let index = 0; index < pattern.length; index++) {
    const character = pattern[index]!;
    if (character === "\\") {
      const next = pattern[++index];
      if (next === undefined || !metacharacters.has(next)) return null;
      result += next;
    } else {
      if (metacharacters.has(character)) return null;
      result += character;
    }
  }
  return result || null;
}
