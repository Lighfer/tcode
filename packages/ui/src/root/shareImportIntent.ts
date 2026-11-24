import type { IProjectService, ImportConversationShareInput } from "@tcode/services";
import type { Locale } from "@tcode/shared";

export type ShareImportIntentStatus =
  | "received"
  | "waiting_for_auth"
  | "importing"
  | "complete"
  | "failed"
  | "cancelled";

export interface ShareImportIntent {
  shareCode: string;
  clientRequestId: string;
  status: ShareImportIntentStatus;
  targetWorkspacePath?: string;
  targetWorkspaceIdentity?: string;
  targetWorkspaceKind?: "local" | "remote";
  targetProjectId?: string | null;
  /** 历史任务尚无项目投影时，只向所属 Host 查询归属，不按目录推断。 */
  targetTaskId?: string;
  /** 只用于判断迟到结果能否自动导航，不发送给分享服务。 */
  navigationStamp?: string;
}

export function createShareImportIntent(
  shareCode: string,
  requestIdFactory: () => string = () =>
    `share-import-request-${globalThis.crypto?.randomUUID?.() ?? Date.now()}`,
  target?: Pick<
    ShareImportIntent,
    | "targetWorkspacePath"
    | "targetWorkspaceIdentity"
    | "targetWorkspaceKind"
    | "targetProjectId"
    | "targetTaskId"
    | "navigationStamp"
  >,
): ShareImportIntent {
  return {
    shareCode,
    clientRequestId: requestIdFactory(),
    status: "received",
    ...(target?.targetWorkspacePath ? { targetWorkspacePath: target.targetWorkspacePath } : {}),
    ...(target?.targetWorkspaceIdentity
      ? { targetWorkspaceIdentity: target.targetWorkspaceIdentity }
      : {}),
    ...(target?.targetWorkspaceKind ? { targetWorkspaceKind: target.targetWorkspaceKind } : {}),
    ...(target?.targetProjectId !== undefined ? { targetProjectId: target.targetProjectId } : {}),
    ...(target?.targetTaskId ? { targetTaskId: target.targetTaskId } : {}),
    ...(target?.navigationStamp ? { navigationStamp: target.navigationStamp } : {}),
  };
}

export function isShareImportIntentSame(
  intent: ShareImportIntent,
  payload: Pick<ShareImportIntent, "shareCode"> & Partial<ShareImportIntent>,
): boolean {
  // 归属已经确认后，任务只用于首次查询，不再参与同项目的重复意图判断。
  const unresolvedTask = intent.targetProjectId === undefined ? intent.targetTaskId : undefined;
  const otherUnresolvedTask =
    payload.targetProjectId === undefined ? payload.targetTaskId : undefined;
  return (
    intent.shareCode === payload.shareCode &&
    (intent.targetWorkspaceIdentity || intent.targetWorkspacePath) ===
      (payload.targetWorkspaceIdentity || payload.targetWorkspacePath) &&
    (intent.targetProjectId ?? null) === (payload.targetProjectId ?? null) &&
    unresolvedTask === otherUnresolvedTask
  );
}

/** 目标在意图中冻结；重试沿用已解析归属，不能因随后切换项目而改变落点。 */
export async function resolveShareImportInput(
  intent: ShareImportIntent,
  projects: IProjectService | undefined,
  locale: Locale,
): Promise<ImportConversationShareInput> {
  const remote = intent.targetWorkspaceKind === "remote" || Boolean(intent.targetWorkspaceIdentity);
  if (
    !remote &&
    intent.targetProjectId === undefined &&
    intent.targetTaskId &&
    intent.targetWorkspacePath
  ) {
    if (!projects) throw new Error("项目归属服务不可用");
    const directories = await projects.resolveSessionDirectories({
      workspacePath: intent.targetWorkspacePath,
      taskId: intent.targetTaskId,
    });
    intent.targetProjectId = directories.projectId;
  }
  return {
    shareCode: intent.shareCode,
    clientRequestId: intent.clientRequestId,
    ...(intent.targetWorkspacePath ? { targetWorkspacePath: intent.targetWorkspacePath } : {}),
    ...(intent.targetWorkspaceIdentity
      ? { targetWorkspaceIdentity: intent.targetWorkspaceIdentity }
      : {}),
    ...(intent.targetWorkspaceKind ? { targetWorkspaceKind: intent.targetWorkspaceKind } : {}),
    ...(!remote && intent.targetProjectId !== undefined
      ? { targetProjectId: intent.targetProjectId }
      : {}),
    locale,
  };
}

/** 导入完成后的提示可以保留打开操作，但旧意图不能抢回已经改变的导航。 */
export function canNavigateToShareImport(intent: ShareImportIntent, currentStamp: string): boolean {
  return !intent.navigationStamp || intent.navigationStamp === currentStamp;
}

export function resolveShareImportFailurePresentation(kind: string): {
  messageId:
    | "conversationShare.import.loginRequired"
    | "conversationShare.import.notFound"
    | "conversationShare.import.expired"
    | "conversationShare.import.revoked"
    | "conversationShare.import.integrityFailed"
    | "conversationShare.import.notAllowed"
    | "conversationShare.import.unsupportedVersion"
    | "conversationShare.import.failed";
  retryable: boolean;
} {
  if (kind === "authentication_required") {
    return {
      messageId: "conversationShare.import.loginRequired",
      retryable: false,
    };
  }
  if (kind === "revoked") {
    return {
      messageId: "conversationShare.import.revoked",
      retryable: false,
    };
  }
  // 只读分享、分享格式版本过新都是重试无法解决的确定性失败。
  // 之前它们落到通用的网络失败提示，用户会误以为是网络问题；对应文案早已存在，只是没有接上。
  if (kind === "import_not_allowed") {
    return {
      messageId: "conversationShare.import.notAllowed",
      retryable: false,
    };
  }
  if (kind === "unsupported_schema_version") {
    return {
      messageId: "conversationShare.import.unsupportedVersion",
      retryable: false,
    };
  }
  return {
    messageId:
      kind === "not_found"
        ? "conversationShare.import.notFound"
        : kind === "expired"
          ? "conversationShare.import.expired"
          : kind === "invalid_contract"
            ? "conversationShare.import.integrityFailed"
            : "conversationShare.import.failed",
    retryable: true,
  };
}
