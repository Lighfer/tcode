import { z } from "zod";

const orderList = z.array(z.string().trim().min(1)).transform((items) => [...new Set(items)]);
const modeOrderSchema = z.object({
  categoryOrder: orderList.optional(),
  pluginOrder: z.record(z.string(), orderList).optional(),
});
const pluginStoreOrderSchema = z.object({
  code: modeOrderSchema.optional().catch(undefined),
  work: modeOrderSchema.optional().catch(undefined),
});

export type PluginStoreModeOrder = z.infer<typeof modeOrderSchema>;
export type PluginStoreOrder = z.infer<typeof pluginStoreOrderSchema>;

/** 排序只是展示配置；错误模式独立回退，不能阻止目录浏览或污染另一种模式。 */
export function parsePluginStoreOrder(value: unknown): PluginStoreOrder | null {
  return pluginStoreOrderSchema.safeParse(value).data ?? null;
}

const publicPluginId = z
  .string()
  .trim()
  .max(256)
  .regex(/^[a-z0-9][a-z0-9._-]*@(tcode-hub|tcode-plugins-official)$/u)
  .refine((value) => value !== "node-repl-host@tcode-plugins-official");
const publicCategory = z
  .string()
  .trim()
  .min(1)
  .max(128)
  .transform((value) => (value === "guides" ? "utilities" : value));
const strictModeOrder = z
  .object({
    categoryOrder: z
      .array(publicCategory)
      .max(256)
      .transform((items) => [...new Set(items)])
      .optional(),
    pluginOrder: z
      .record(
        publicCategory,
        z
          .array(publicPluginId)
          .max(1024)
          .transform((items) => [...new Set(items)]),
      )
      .optional(),
  })
  .strict();
const strictOrder = z
  .object({ code: strictModeOrder.optional(), work: strictModeOrder.optional() })
  .strict();

/** 新Hub来源先拒绝非法业务数据；旧展示解析器继续保留单模式回退兼容。 */
export function parsePublicPluginStoreOrder(value: unknown): PluginStoreOrder | null {
  if (value === undefined || value === null) return null;
  if (value && typeof value === "object")
    for (const mode of Object.values(value)) {
      if (!mode || typeof mode !== "object" || !("pluginOrder" in mode)) continue;
      const groups = mode.pluginOrder;
      if (groups && typeof groups === "object") {
        const keys = Object.keys(groups).map((key) =>
          key.trim() === "guides" ? "utilities" : key.trim(),
        );
        if (new Set(keys).size !== keys.length) throw new Error("公共市场的重复分类需合并");
      }
    }
  const parsed = strictOrder.safeParse(value);
  if (!parsed.success) throw new Error("公共市场顺序不正确");
  return parsed.data;
}
