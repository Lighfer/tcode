// 扩展进程使用的 App ↔ CLI 插件只读查询：App（services）与 CLI（bootstrap）共用这里的严格 schema；index.ts 统一导出。
import { z } from "zod";

const nonEmptyString = z.string().trim().min(1);
const pluginOptionValueSchema = z.union([z.string(), z.number(), z.boolean()]);

/** 查询失败时 `ProtocolRequestError.data` 的形状。App 只按 `code` 分支，不读错误文本。 */
export const tcodePluginQueryErrorDataSchema = z.object({ code: nonEmptyString }).strict();
export type TCodePluginQueryErrorData = z.infer<typeof tcodePluginQueryErrorDataSchema>;

// ── plugins/readUserOptions ──
// 本插件 user 层的有效值（清单默认值 ⊕ user 层选项，含敏感值）。只给 App 的扩展 settings 能力用。
export const TCODE_PLUGIN_READ_USER_OPTIONS_ERROR_CODES = {
  /** 插件不在 user 视图的发现结果里（JSON-RPC -32602）。 */
  pluginNotFound: "plugin_not_found",
} as const;

export const tcodePluginsReadUserOptionsParamsSchema = z
  .object({ pluginId: nonEmptyString })
  .strict();
export type TCodePluginsReadUserOptionsParams = z.infer<
  typeof tcodePluginsReadUserOptionsParamsSchema
>;
export const tcodePluginsReadUserOptionsResultSchema = z
  .object({ values: z.record(z.string(), pluginOptionValueSchema) })
  .strict();
export type TCodePluginsReadUserOptionsResult = z.infer<
  typeof tcodePluginsReadUserOptionsResultSchema
>;

// ── plugins/mentionItems ──
// 输入框 `@` 面板里 `tool` target 的候选项：CLI 在会话现有的 MCP 连接上调插件工具，
// 按下面的严格 schema 校验 `structuredContent.items`。不设计取消，App 只采用最新 seq 的结果。
export const TCODE_PLUGIN_MENTION_LIMITS = {
  maxItems: 50,
  idMaxChars: 200,
  labelMaxChars: 120,
  descriptionMaxChars: 500,
  iconMaxChars: 100,
  insertTextMaxChars: 4000,
  queryMaxChars: 1000,
  toolNameMaxChars: 200,
} as const;

/**
 * 稳定错误码。引用类（插件、工具找不到或不可调）用 JSON-RPC -32602；
 * 执行类（授权被拒、工具报错、结果不合 schema）用 -32000。会话不在内存用 -32004（sessionUnavailable）。
 */
export const TCODE_PLUGIN_MENTION_ERROR_CODES = {
  pluginUnavailable: "plugin_mention_plugin_unavailable",
  toolNotFound: "plugin_mention_tool_not_found",
  toolNotAppVisible: "plugin_mention_tool_not_app_visible",
  toolDenied: "plugin_mention_tool_denied",
  toolFailed: "plugin_mention_tool_failed",
  resultInvalid: "plugin_mention_result_invalid",
} as const;
export type TCodePluginMentionErrorCode =
  (typeof TCODE_PLUGIN_MENTION_ERROR_CODES)[keyof typeof TCODE_PLUGIN_MENTION_ERROR_CODES];

export const tcodePluginMentionItemSchema = z
  .object({
    id: z.string().min(1).max(TCODE_PLUGIN_MENTION_LIMITS.idMaxChars),
    label: z.string().min(1).max(TCODE_PLUGIN_MENTION_LIMITS.labelMaxChars),
    description: z.string().max(TCODE_PLUGIN_MENTION_LIMITS.descriptionMaxChars).optional(),
    icon: z.string().min(1).max(TCODE_PLUGIN_MENTION_LIMITS.iconMaxChars).optional(),
    insertText: z.string().min(1).max(TCODE_PLUGIN_MENTION_LIMITS.insertTextMaxChars),
  })
  .strict();
export type TCodePluginMentionItem = z.infer<typeof tcodePluginMentionItemSchema>;
export const tcodePluginMentionItemsSchema = z
  .array(tcodePluginMentionItemSchema)
  .max(TCODE_PLUGIN_MENTION_LIMITS.maxItems);

export const tcodePluginsMentionItemsParamsSchema = z
  .object({
    sessionId: nonEmptyString,
    pluginId: nonEmptyString,
    /** 插件 MCP server 上的原始工具名，不是模型可见的 `mcp__…` 名。 */
    tool: nonEmptyString.max(TCODE_PLUGIN_MENTION_LIMITS.toolNameMaxChars),
    /** `@` 后的输入，可以是空串。 */
    query: z.string().max(TCODE_PLUGIN_MENTION_LIMITS.queryMaxChars),
  })
  .strict();
export type TCodePluginsMentionItemsParams = z.infer<typeof tcodePluginsMentionItemsParamsSchema>;
export const tcodePluginsMentionItemsResultSchema = z
  .object({ items: tcodePluginMentionItemsSchema })
  .strict();
export type TCodePluginsMentionItemsResult = z.infer<typeof tcodePluginsMentionItemsResultSchema>;
