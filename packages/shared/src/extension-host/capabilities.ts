import { z } from "zod";
import { contextCompositionSchema } from "#src/tcode-protocol-v4/context-composition/contract.js";
import type { CapabilityDef } from "#src/extension-host/capabilityTypes.js";
import { EXTENSION_ERROR_CODES, type ExtensionError } from "#src/extension-host/errors.js";
import { extensionGrantSchema } from "#src/extension-host/grants.js";
import { extensionEnvSchema } from "#src/extension-host/env.js";
import { generationMetricsSchema } from "#src/extension-host/generation.js";
import { extensionModelListSchema } from "#src/extension-host/models.js";
import {
  notificationsShowInputSchema,
  notificationsShowResultSchema,
} from "#src/extension-host/notifications.js";
import { extensionLocalIdSchema } from "#src/extension-host/manifest.js";
import { SESSION_CAPABILITIES } from "#src/extension-host/sessionCapabilities.js";
import {
  extensionSettingsSchema,
  extensionSettingsUpdateSchema,
} from "#src/extension-host/settings.js";
import { scopeInputSchema } from "#src/extension-host/slots.js";
import {
  workbenchSessionSchema,
  workbenchStartDraftInputSchema,
} from "#src/extension-host/workbench.js";

export type { CapabilityDef } from "#src/extension-host/capabilityTypes.js";

// 能力表：扩展能力的唯一定义。表里没有的能力就不存在。

const sessionIdSchema = z.string().min(1).max(200);

/** 键是能力 id `<命名空间>.<名字>`，例如 `context.get`。 */
export const EXTENSION_CAPABILITIES = {
  "context.get": {
    kind: "call",
    input: z.strictObject({ sessionId: sessionIdSchema }),
    output: contextCompositionSchema.nullable(),
    backend: "pump",
    grant: "none",
  },
  "context.onDidChange": {
    kind: "subscribe",
    input: z.undefined(),
    output: z.strictObject({
      sessionId: sessionIdSchema,
      revision: z.number().int().nonnegative(),
    }),
    backend: "pump",
    grant: "none",
  },
  "models.onDidGenerate": {
    kind: "subscribe",
    input: z.undefined(),
    output: generationMetricsSchema,
    backend: "pump",
    grant: "none",
  },
  "models.list": {
    kind: "call",
    input: z.undefined(),
    output: extensionModelListSchema,
    backend: "service",
    grant: "none",
  },
  "workbench.visibleSessions": {
    kind: "call",
    input: z.undefined(),
    output: z.array(workbenchSessionSchema),
    backend: "renderer",
    grant: "none",
  },
  "workbench.onDidChange": {
    kind: "subscribe",
    input: z.undefined(),
    output: z.strictObject({ sessions: z.array(workbenchSessionSchema) }),
    backend: "renderer",
    grant: "none",
  },
  "workbench.startDraft": {
    kind: "call",
    input: workbenchStartDraftInputSchema,
    output: z.undefined(),
    backend: "renderer",
    grant: "none",
  },
  "env.get": {
    kind: "call",
    input: z.undefined(),
    output: extensionEnvSchema,
    backend: "renderer",
    grant: "none",
  },
  "env.onDidChange": {
    kind: "subscribe",
    input: z.undefined(),
    output: extensionEnvSchema,
    backend: "renderer",
    grant: "none",
  },
  "settings.get": {
    kind: "call",
    input: z.undefined(),
    output: extensionSettingsSchema,
    backend: "service",
    grant: "none",
  },
  "settings.onDidChange": {
    kind: "subscribe",
    input: z.undefined(),
    output: extensionSettingsSchema,
    backend: "service",
    grant: "none",
  },
  ...SESSION_CAPABILITIES,
  "settings.update": {
    kind: "call",
    input: extensionSettingsUpdateSchema,
    output: z.undefined(),
    backend: "service",
    grant: "none",
  },
  "grants.request": {
    kind: "call",
    input: z.undefined(),
    output: z.strictObject({ granted: z.array(extensionGrantSchema) }),
    backend: "renderer",
    grant: "none",
  },
  "notifications.show": {
    kind: "call",
    input: notificationsShowInputSchema,
    output: notificationsShowResultSchema,
    backend: "renderer",
    grant: "notifications",
  },
  "views.open": {
    kind: "call",
    input: z.strictObject({ viewId: extensionLocalIdSchema, scope: scopeInputSchema.optional() }),
    output: z.undefined(),
    backend: "renderer",
    grant: "none",
  },
} as const satisfies Record<string, CapabilityDef>;

/** 由本地部分包装的能力：ctx 上的入口在 ExtensionLocalContext 里（先校验 id 是否声明），不由能力表自动生成。 */
export const LOCALLY_WRAPPED_CAPABILITIES = ["views.open"] as const;
export type LocallyWrappedCapabilityId = (typeof LOCALLY_WRAPPED_CAPABILITIES)[number];

export function isLocallyWrappedCapability(id: string): id is LocallyWrappedCapabilityId {
  return (LOCALLY_WRAPPED_CAPABILITIES as readonly string[]).includes(id);
}

export type ExtensionCapabilityTable = typeof EXTENSION_CAPABILITIES;
export type CapabilityId = keyof ExtensionCapabilityTable & string;
export type CapabilityInput<K extends CapabilityId> = z.input<ExtensionCapabilityTable[K]["input"]>;
export type CapabilityOutput<K extends CapabilityId> = z.output<
  ExtensionCapabilityTable[K]["output"]
>;

export function getCapabilityDef(id: string): CapabilityDef | undefined {
  return Object.hasOwn(EXTENSION_CAPABILITIES, id)
    ? (EXTENSION_CAPABILITIES as Record<string, CapabilityDef>)[id]
    : undefined;
}

export function listCapabilities(): Array<[string, CapabilityDef]> {
  return Object.entries(EXTENSION_CAPABILITIES as Record<string, CapabilityDef>);
}

export const capabilityCallInputSchema = z.strictObject({
  pluginId: z.string().min(1),
  capabilityId: z.string().min(1),
  input: z.unknown().optional(),
});
export type CapabilityCallInput = z.infer<typeof capabilityCallInputSchema>;

export const capabilitySubscribeInputSchema = capabilityCallInputSchema;
export type CapabilitySubscribeInput = CapabilityCallInput;

export const capabilitySubscriptionMessageSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("event"), event: z.unknown() }),
  z.strictObject({
    kind: z.literal("error"),
    code: z.enum(EXTENSION_ERROR_CODES),
    message: z.string(),
  }),
]);
export type CapabilitySubscriptionMessage = z.infer<typeof capabilitySubscriptionMessageSchema>;

export interface CapabilityDisposable {
  dispose(): void;
}

/** 订阅结束时的错误；之后这个监听不再收到事件。 */
export type CapabilitySubscriptionErrorListener = (error: ExtensionError) => void;

type CallInput<D extends CapabilityDef> = D["requestIdentity"] extends true
  ? Omit<z.input<D["input"]>, "requestId"> & { requestId?: string }
  : z.input<D["input"]>;

type CapabilityMember<D extends CapabilityDef> = D["kind"] extends "call"
  ? z.input<D["input"]> extends undefined
    ? () => Promise<z.output<D["output"]>>
    : (input: CallInput<D>) => Promise<z.output<D["output"]>>
  : z.input<D["input"]> extends undefined
    ? (
        listener: (event: z.output<D["output"]>) => void,
        onError?: CapabilitySubscriptionErrorListener,
      ) => CapabilityDisposable
    : (
        input: z.input<D["input"]>,
        listener: (event: z.output<D["output"]>) => void,
        onError?: CapabilitySubscriptionErrorListener,
      ) => CapabilityDisposable;

type NamespaceOf<K extends string> = K extends `${infer NS}.${string}` ? NS : never;
type MemberOf<K extends string, NS extends string> = K extends `${NS}.${infer Name}` ? Name : never;

/** 由能力表推导出 ctx 的能力部分：`"context.get"` → `ctx.context.get`。 */
export type CapabilityContext<T extends Record<string, CapabilityDef>> = {
  readonly [NS in NamespaceOf<keyof T & string>]: {
    readonly [K in keyof T & string as MemberOf<K, NS>]: CapabilityMember<T[K]>;
  };
};

export type ExtensionCapabilityInput<K extends CapabilityId> = CallInput<
  ExtensionCapabilityTable[K]
>;
export type ExtensionCapabilityOutput<K extends CapabilityId> = z.output<
  ExtensionCapabilityTable[K]["output"]
>;
