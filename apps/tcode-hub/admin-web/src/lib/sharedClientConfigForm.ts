import { parseSharedMarketOrder, type SharedMarketOrder } from "../../../src/contract.js";

export interface PublicPluginChoice {
  id: string;
  name: string;
  category: string;
}
export const BUILTIN_PUBLIC_PLUGIN_CHOICES: readonly PublicPluginChoice[] = [
  { id: "browser-use@tcode-plugins-official", name: "浏览器操作", category: "productivity" },
  { id: "document-skills@tcode-plugins-official", name: "文档技能", category: "productivity" },
  { id: "plugin-creator@tcode-plugins-official", name: "插件创建器", category: "utilities" },
  { id: "skill-creator@tcode-plugins-official", name: "技能创建器", category: "utilities" },
];
export const PUBLIC_CATEGORY_CHOICES = [
  { id: "productivity", name: "生产力" },
  { id: "developer-tools", name: "开发者工具" },
  { id: "utilities", name: "实用工具" },
  { id: "finance", name: "金融" },
  { id: "legal", name: "法律" },
  { id: "template", name: "模板" },
  { id: "other", name: "其他" },
] as const;
export function marketDraft(value: unknown): SharedMarketOrder {
  return structuredClone(parseSharedMarketOrder(value ?? {}) ?? {});
}
export function moveChoice(values: readonly string[], index: number, delta: number): string[] {
  const target = index + delta;
  const copy = [...values];
  if (index < 0 || index >= copy.length || target < 0 || target >= copy.length) return copy;
  [copy[index], copy[target]] = [copy[target]!, copy[index]!];
  return copy;
}
export function pluginChoices(entries: readonly PublicPluginChoice[]): PublicPluginChoice[] {
  const choices = new Map(BUILTIN_PUBLIC_PLUGIN_CHOICES.map((value) => [value.id, value]));
  for (const entry of entries)
    if (entry.id !== "node-repl-host@tcode-plugins-official")
      choices.set(entry.id, {
        ...entry,
        category: entry.category === "guides" ? "utilities" : entry.category || "other",
      });
  return [...choices.values()];
}
