import type {
  CapabilityId,
  ExtensionCapabilityInput,
  ExtensionCapabilityOutput,
  ExtensionCapabilityTable,
} from "#src/extension-host/capabilities.js";

// ctx.sessions 上 call 动作的入参与返回：由能力表推导，与 ctx 成员同一份类型。
export type {
  AppProjectRef,
  AppSessionRef,
  AppWorkspaceRef,
} from "@tcode/session-control/contracts";

type SessionCallId = {
  [K in CapabilityId]: K extends `sessions.${string}`
    ? ExtensionCapabilityTable[K]["kind"] extends "call"
      ? K
      : never
    : never;
}[CapabilityId];

/** `ctx.sessions` 上的 call 动作名：12 个 facade 动作与 `readRows` / 交互动作。 */
export type SessionAction = SessionCallId extends `sessions.${infer A}` ? A : never;

/** 例：`SessionActionInput<"createSession">`。带请求身份的动作 `requestId` 可选，扩展进程补。 */
export type SessionActionInput<A extends SessionAction> = ExtensionCapabilityInput<
  Extract<SessionCallId, `sessions.${A}`>
>;
export type SessionActionResult<A extends SessionAction> = ExtensionCapabilityOutput<
  Extract<SessionCallId, `sessions.${A}`>
>;
