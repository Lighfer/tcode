import { z } from "zod";
import { appClientSessionModeSchema } from "@tcode/session-control/contracts";
import { commandPayloadSchemas } from "#src/tcode-protocol-v4/command.js";
import { pendingInteractionSchema } from "#src/tcode-protocol-v4/snapshot.js";

// 插件回答审批、提问与切换权限模式：只对插件项目里的会话开放；
// 只投影工具审批（permission）与 AskUserQuestion（userInput）两种交互。

const sessionIdSchema = z.string().min(1).max(200);
const requestIdSchema = z.string().min(1).max(200);

/** 插件能看到、能回答的交互种类。 */
export const EXTENSION_ANSWERABLE_INTERACTION_KINDS = ["permission", "userInput"] as const;
export type ExtensionAnswerableInteractionKind =
  (typeof EXTENSION_ANSWERABLE_INTERACTION_KINDS)[number];

export function isExtensionAnswerableInteraction(kind: string): boolean {
  return (EXTENSION_ANSWERABLE_INTERACTION_KINDS as readonly string[]).includes(kind);
}

/** 插件可以切换到的权限模式：宿主权限菜单的三档。 */
export const extensionPermissionModeSchema = appClientSessionModeSchema;
export type ExtensionPermissionMode = z.infer<typeof extensionPermissionModeSchema>;

/** 完全访问（yolo）：要清单声明并授权 sessions.fullAccess。 */
export const EXTENSION_FULL_ACCESS_MODE = "yolo" as const;

/** 会话的待处理交互与当前权限模式。 */
export const sessionInteractionsEventSchema = z.strictObject({
  sessionId: sessionIdSchema,
  logEpoch: z.string(),
  revision: z.number(),
  mode: z.string(),
  interactions: z.array(pendingInteractionSchema),
});
export type SessionInteractionsEvent = z.infer<typeof sessionInteractionsEventSchema>;

/** answer 与 v4 resolveInteraction 的 answer 同一份定义，原样转给 CLI。 */
export const sessionResolveInteractionInputSchema = z.strictObject({
  sessionId: sessionIdSchema,
  interactionId: z.string().min(1).max(200),
  answer: commandPayloadSchemas.resolveInteraction.shape.answer,
  requestId: requestIdSchema,
});
export type SessionResolveInteractionInput = z.infer<typeof sessionResolveInteractionInputSchema>;

export const sessionResolveInteractionResultSchema = z.strictObject({
  status: z.enum(["accepted", "stale"]),
});
export type SessionResolveInteractionResult = z.infer<typeof sessionResolveInteractionResultSchema>;

export const sessionSetPermissionModeInputSchema = z.strictObject({
  sessionId: sessionIdSchema,
  mode: extensionPermissionModeSchema,
  requestId: requestIdSchema,
});
export type SessionSetPermissionModeInput = z.infer<typeof sessionSetPermissionModeInputSchema>;

export const sessionSetPermissionModeResultSchema = z.strictObject({
  status: z.enum(["accepted", "unchanged"]),
});
export type SessionSetPermissionModeResult = z.infer<typeof sessionSetPermissionModeResultSchema>;
