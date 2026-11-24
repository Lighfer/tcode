// @tcode/plugin-api/sessions：会话投影 v1、会话动作的入参与返回、读事件。
export type {
  // 会话动作：SessionActionInput<"createSession"> 等
  SessionAction,
  SessionActionInput,
  SessionActionResult,
  // 会话引用（读出来原样传给写动作）
  AppProjectRef,
  AppSessionRef,
  AppWorkspaceRef,
  // 读连接
  SessionConversationEvent,
  SessionListEvent,
  SessionListRow,
  SessionReadRowsInput,
  SessionReadRowsResult,
  SessionRow,
  SessionRowsEvent,
  SessionTargetInput,
  // 回答审批、提问与切换权限模式
  ExtensionAnswerableInteractionKind,
  ExtensionPermissionMode,
  SessionInteractionsEvent,
  SessionResolveInteractionInput,
  SessionResolveInteractionResult,
  SessionSetPermissionModeInput,
  SessionSetPermissionModeResult,
} from "@tcode/shared/extension-host";
