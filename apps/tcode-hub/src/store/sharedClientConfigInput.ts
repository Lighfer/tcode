import { z } from "zod";

const category = z
  .string()
  .trim()
  .min(1)
  .max(128)
  .transform((value) => (value === "guides" ? "utilities" : value));
const categoryOrder = z
  .array(category)
  .max(256)
  .transform((values) => [...new Set(values)]);
const pluginId = z
  .string()
  .trim()
  .max(256)
  .regex(/^[a-z0-9][a-z0-9._-]*@(tcode-hub|tcode-plugins-official)$/u)
  .refine((value) => value !== "node-repl-host@tcode-plugins-official");
const modeOrder = z
  .object({
    categoryOrder: categoryOrder.optional(),
    pluginOrder: z
      .record(
        category,
        z
          .array(pluginId)
          .max(1024)
          .transform((values) => [...new Set(values)]),
      )
      .optional(),
  })
  .strict();
const marketOrder = z.object({ code: modeOrder.optional(), work: modeOrder.optional() }).strict();
const helpUrl = z
  .string()
  .trim()
  .max(2048)
  .url()
  .refine((value) => {
    try {
      const url = new URL(value);
      return ["http:", "https:"].includes(url.protocol) && !url.username && !url.password;
    } catch {
      return false;
    }
  });
const feedback = z
  .object({
    community_urls: z
      .object({ "zh-CN": helpUrl.optional(), "en-US": helpUrl.optional() })
      .strict()
      .optional(),
  })
  .strict();

export type SharedMarketOrder = z.infer<typeof marketOrder>;
export type SharedHelpConfig = z.infer<typeof feedback>;
const uiRecommendations = z
  .array(
    z
      .object({
        pluginId,
        surfaceId: z
          .string()
          .trim()
          .min(1)
          .max(128)
          .regex(/^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/u),
      })
      .strict(),
  )
  .max(64);

/** 推荐只引用公开市场身份，不改变个人安装、启停与实际 surface 可用性。 */
export function parseSharedUiRecommendations(value: unknown): z.infer<typeof uiRecommendations> {
  const parsed = uiRecommendations.safeParse(value);
  if (!parsed.success) throw new Error("插件推荐需要公开插件完整ID和有效surfaceId列表，最多64项");
  return parsed.data.filter(
    (item, index, values) =>
      values.findIndex(
        (other) => other.pluginId === item.pluginId && other.surfaceId === item.surfaceId,
      ) === index,
  );
}

export function parseSharedMarketOrder(value: unknown): SharedMarketOrder | null {
  if (value === null) return null;
  if (value && typeof value === "object")
    for (const mode of Object.values(value)) {
      if (!mode || typeof mode !== "object" || !("pluginOrder" in mode)) continue;
      const groups = mode.pluginOrder;
      if (groups && typeof groups === "object") {
        const keys = Object.keys(groups).map((key) =>
          key.trim() === "guides" ? "utilities" : key.trim(),
        );
        if (new Set(keys).size !== keys.length)
          throw new Error("分类名称归一化后发生冲突，请先合并这些分类的插件顺序");
      }
    }
  const parsed = marketOrder.safeParse(value);
  if (!parsed.success)
    throw new Error("市场顺序需要合法分类列表和公开插件完整ID，不能包含内部宿主或个人来源");
  return parsed.data;
}
export function parseSharedHelpConfig(value: unknown): SharedHelpConfig | null {
  // 原帮助信封接受null撤销；保留这个合法历史值，避免导出后无法再导入。
  if (value === null) return null;
  const parsed = feedback.safeParse(value);
  if (!parsed.success)
    throw new Error("帮助入口需要中文或英文客户端的HTTP(S)链接，不能包含URL凭据或其它字段");
  return parsed.data;
}
