import { z } from "zod";
import {
  TCODE_PLUGIN_MENTION_LIMITS,
  tcodePluginMentionItemsSchema,
} from "#src/tcode-protocol/plugin-host-queries/contract.js";
import { resolvedScopeSchema } from "#src/extension-host/slots.js";

// composer.mention 的候选项查询：Renderer → Window Host。
// command 条目由扩展命令提供候选项，tool 条目由 CLI 在会话里调插件工具（plugins/mentionItems）。

/** composer.mention 命令收到的参数（CommandCall.args）。 */
export interface MentionCommandArgs {
  query: string;
}

export const provideMentionItemsInputSchema = z.strictObject({
  /** 条目全局 id `<pluginId>/<itemId>`：必须是静态表里 composer.mention 的可用条目。 */
  entry: z.string().min(1),
  /** `@` 后的输入，可以是空串。 */
  query: z.string().max(TCODE_PLUGIN_MENTION_LIMITS.queryMaxChars),
  /** 当前会话（草稿为预热会话）；没有会话时为工作区。tool 条目要求会话。 */
  scope: resolvedScopeSchema,
  seq: z.number().int().nonnegative(),
});
export type ProvideMentionItemsInput = z.infer<typeof provideMentionItemsInputSchema>;

/** Window Host 产生的错误码。tool 条目另可带回 CLI 的 TCODE_PLUGIN_MENTION_ERROR_CODES。 */
export const MENTION_ITEMS_ERROR_CODES = {
  notDeclared: "not-declared",
  hostUnavailable: "host-unavailable",
  commandFailed: "command-failed",
  invalidResult: "invalid-result",
  noSession: "no-session",
  sessionUnavailable: "session-unavailable",
  internal: "internal",
} as const;

const seqSchema = z.number().int().nonnegative();

/** 查询结果：错误码通过 union 显式带回给 Renderer，不依赖抛出的文本解析。 */
export const mentionItemsResultSchema = z.discriminatedUnion("status", [
  z.strictObject({ seq: seqSchema, status: z.literal("ok"), items: tcodePluginMentionItemsSchema }),
  z.strictObject({ seq: seqSchema, status: z.literal("unsupported") }),
  z.strictObject({ seq: seqSchema, status: z.literal("error"), code: z.string().min(1) }),
]);
export type MentionItemsResult = z.infer<typeof mentionItemsResultSchema>;
