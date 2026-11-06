import { parseSharedMarketOrder, type SharedMarketOrder } from "../../../src/contract.js";

export interface PublicPluginChoice {
  id: string;
  name: string;
  category: string;
}
export const BUILTIN_PUBLIC_PLUGIN_CHOICES: readonly PublicPluginChoice[] = [
  { id: "documents@tcode-plugins-official", name: "Word文档", category: "productivity" },
  { id: "pdf@tcode-plugins-official", name: "PDF文档", category: "productivity" },
  { id: "presentations@tcode-plugins-official", name: "演示文稿", category: "productivity" },
  { id: "spreadsheets@tcode-plugins-official", name: "电子表格", category: "productivity" },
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

const MARKET_MODE_LABELS = { code: "开发界面", work: "办公界面" } as const;

/** 当前公共市场顺序的一句话摘要；没有共享配置或无法解析时也给出明确说明。 */
export function describeMarketOrder(value: unknown): string {
  if (value === undefined) return "沿用客户端默认顺序";
  let draft: SharedMarketOrder;
  try {
    draft = marketDraft(value);
  } catch {
    return "已有配置无法按当前表单解析，请核对后恢复默认";
  }
  const parts = (["code", "work"] as const).flatMap((mode) => {
    const order = draft[mode];
    return order
      ? [
          `${MARKET_MODE_LABELS[mode]}：分类 ${order.categoryOrder?.length ?? 0} 项，插件分组 ${Object.keys(order.pluginOrder ?? {}).length} 个`,
        ]
      : [];
  });
  return parts.length ? parts.join("；") : "已有配置，未指定顺序";
}
