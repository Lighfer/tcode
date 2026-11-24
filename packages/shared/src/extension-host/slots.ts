import { z } from "zod";
import { tcodePluginMentionItemsSchema } from "#src/tcode-protocol/plugin-host-queries/contract.js";

// 插槽目录与动态值：EXTENSION_SLOTS 是插槽 id 的唯一定义，清单校验、渲染与文档均读取此处。

export const SLOT_TARGET_KINDS = ["view", "command", "surface", "tool"] as const;
export type SlotTargetKind = (typeof SLOT_TARGET_KINDS)[number];

/** 目标在扩展进程里的 target：扩展进程停止时这类条目不可用。 */
export function isExtensionTargetKind(kind: SlotTargetKind): kind is "view" | "command" {
  return kind === "view" || kind === "command";
}

export const fileExtensionSchema = z
  .string()
  .regex(/^\.[A-Za-z0-9][A-Za-z0-9._-]{0,31}$/, "a file extension starts with a dot, e.g. .csv");
export const fileExtensionsSchema = z.array(fileExtensionSchema).min(1).max(20);

export interface ExtensionSlotDef {
  targets: readonly SlotTargetKind[];
  scope: "app" | "workspace" | "session";
  maxItemsPerPlugin: number;
  itemFields?: z.ZodRawShape;
  commandResult?: z.ZodType;
}

export const EXTENSION_SLOTS = {
  "composer.status": { targets: ["command"], scope: "session", maxItemsPerPlugin: 1 },
  "sidePane.launcher": { targets: ["view"], scope: "workspace", maxItemsPerPlugin: 5 },
  "nav.primary": { targets: ["view", "surface"], scope: "app", maxItemsPerPlugin: 1 },
  "file.viewer": {
    targets: ["view", "surface"],
    scope: "workspace",
    maxItemsPerPlugin: 5,
    itemFields: { fileExtensions: fileExtensionsSchema },
  },
  "composer.mention": {
    targets: ["command", "tool"],
    scope: "session",
    maxItemsPerPlugin: 3,
    commandResult: tcodePluginMentionItemsSchema,
  },
} as const satisfies Record<string, ExtensionSlotDef>;

export type ExtensionSlotId = keyof typeof EXTENSION_SLOTS;
export const EXTENSION_SLOT_IDS = Object.keys(EXTENSION_SLOTS) as ExtensionSlotId[];
export const extensionSlotIdSchema = z.enum(
  EXTENSION_SLOT_IDS as [ExtensionSlotId, ...ExtensionSlotId[]],
);

export function isExtensionSlotId(value: string): value is ExtensionSlotId {
  return Object.hasOwn(EXTENSION_SLOTS, value);
}

export const SLOT_TEXT_MAX_LENGTH = 40;
export const SLOT_TOOLTIP_MAX_LENGTH = 200;

export const SLOT_BADGE_MAX_COUNT = 9999;
export const slotBadgeSchema = z.union([
  z.number().int().min(1).max(SLOT_BADGE_MAX_COUNT),
  z.literal("dot"),
]);
export type SlotBadge = z.infer<typeof slotBadgeSchema>;

export const slotValueSchema = z.strictObject({
  text: z.string().max(SLOT_TEXT_MAX_LENGTH).optional(),
  tooltip: z.string().max(SLOT_TOOLTIP_MAX_LENGTH).optional(),
  visible: z.boolean().optional(),
  badge: slotBadgeSchema.optional(),
});
export type SlotValue = z.infer<typeof slotValueSchema>;

export const slotItemPatchSchema = z.strictObject({
  text: z.string().max(SLOT_TEXT_MAX_LENGTH).nullable().optional(),
  tooltip: z.string().max(SLOT_TOOLTIP_MAX_LENGTH).nullable().optional(),
  visible: z.boolean().nullable().optional(),
  badge: slotBadgeSchema.nullable().optional(),
});
export type SlotItemPatch = z.infer<typeof slotItemPatchSchema>;

const SLOT_VALUE_FIELDS = ["text", "tooltip", "visible", "badge"] as const;

export function applySlotPatch(
  current: SlotValue | undefined,
  patch: SlotItemPatch,
): SlotValue | null {
  const next: Record<string, unknown> = { ...current };
  for (const field of SLOT_VALUE_FIELDS) {
    if (!(field in patch)) continue;
    const value = patch[field];
    if (value === null || value === undefined) delete next[field];
    else next[field] = value;
  }
  return Object.keys(next).length > 0 ? (next as SlotValue) : null;
}

export const workspaceRefSchema = z.strictObject({
  workspacePath: z.string().min(1),
  workspaceIdentity: z.string().min(1).optional(),
});
export type WorkspaceRef = z.infer<typeof workspaceRefSchema>;

const sessionIdSchema = z.string().min(1).max(200);

export const scopeInputSchema = z.union([
  z.literal("app"),
  z.strictObject({ workspace: workspaceRefSchema }),
  z.strictObject({ sessionId: sessionIdSchema }),
]);
export type ScopeInput = z.infer<typeof scopeInputSchema>;

export const resolvedScopeSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("app") }),
  z.strictObject({ kind: z.literal("workspace"), workspace: workspaceRefSchema }),
  z.strictObject({
    kind: z.literal("session"),
    workspace: workspaceRefSchema,
    sessionId: sessionIdSchema,
  }),
]);
export type ResolvedScope = z.infer<typeof resolvedScopeSchema>;

export type SlotScopeKey = "app" | `ws:${string}` | `session:${string}`;

export function workspaceScopeKey(workspace: WorkspaceRef): `ws:${string}` {
  return `ws:${workspace.workspaceIdentity?.trim() || workspace.workspacePath}`;
}

export function slotScopeKey(scope: ScopeInput | ResolvedScope | undefined): SlotScopeKey {
  if (scope === undefined || scope === "app") return "app";
  if ("kind" in scope) {
    if (scope.kind === "app") return "app";
    if (scope.kind === "workspace") return workspaceScopeKey(scope.workspace);
    return `session:${scope.sessionId}`;
  }
  if ("sessionId" in scope) return `session:${scope.sessionId}`;
  return workspaceScopeKey(scope.workspace);
}

export function mergeSlotValues(
  values: Readonly<Record<string, SlotValue>> | undefined,
  keys: readonly SlotScopeKey[],
): SlotValue {
  const merged: SlotValue = {};
  if (!values) return merged;
  for (const key of keys) {
    const value = values[key];
    if (!value) continue;
    for (const field of SLOT_VALUE_FIELDS) {
      if (value[field] !== undefined) (merged as Record<string, unknown>)[field] = value[field];
    }
  }
  return merged;
}
