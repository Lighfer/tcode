import { resolve } from "node:path";
import { resolveWorkspaceHookTrustIdentityForWorkspace } from "@tcode/adapters/config";
import {
  tcodeProtocolMethods,
  type TCodeProtocolNotification,
  type TCodeProtocolRequestId,
  type TCodeWorkspaceRef,
} from "@tcode/shared";
import {
  parseSessionsIndexTopic,
  parseWorkspaceConfigTopic,
  V4_METHODS,
  V4_NOTIFICATIONS,
} from "@tcode/shared/tcode-protocol-v4";
import type { ConversationV4Gateway } from "../tcode-protocol-v4/v4-gateway.js";
import type { TCodeProtocolSessionRecord } from "./server-types.js";

export interface ServerPostResponseBatch {
  readonly messages: readonly TCodeProtocolNotification[];
  commit(): boolean;
}

export const PLUGIN_PREPARATION_MUTATION_METHODS = new Set<string>([
  tcodeProtocolMethods.pluginsSetEnabled,
  tcodeProtocolMethods.pluginsInstall,
  tcodeProtocolMethods.pluginsUninstall,
  tcodeProtocolMethods.pluginsUpdate,
  tcodeProtocolMethods.pluginsRestoreBuiltin,
  tcodeProtocolMethods.pluginsConfigure,
  tcodeProtocolMethods.pluginsMarketplaceAdd,
  tcodeProtocolMethods.pluginsMarketplaceRemove,
  tcodeProtocolMethods.pluginsMarketplaceUpdate,
]);

/**
 * Trust store 落盘后各 session 的 coordinator 内存镜像不会自动更新。
 * pretrust 授权成功后按 Trust identity 通知同进程所有匹配的活跃 session 重载。
 */
export async function notifyWorkspaceHookTrustGrantSessions(input: {
  grantedWorkspace?: TCodeWorkspaceRef;
  sessions: Map<string, TCodeProtocolSessionRecord>;
}): Promise<void> {
  if (!input.grantedWorkspace) return;
  // Trust record 按 Trust identity 共享：源仓库授予后，同进程内它的受管 worktree session 也必须重载。
  const trustIdentityOf = (workspace: TCodeWorkspaceRef) =>
    resolveWorkspaceHookTrustIdentityForWorkspace({
      workspacePath: resolve(workspace.workspacePath),
      ...(workspace.workspaceIdentity?.trim()
        ? { workspaceIdentity: workspace.workspaceIdentity.trim() }
        : {}),
    });
  const granted = await trustIdentityOf(input.grantedWorkspace);
  const records = [...input.sessions.values()];
  const identities = await Promise.all(records.map((record) => trustIdentityOf(record.workspace)));
  await Promise.all(
    records
      .filter((_record, index) => identities[index] === granted)
      .map((record) => record.app.reloadWorkspaceHookTrust()),
  );
}

/** 分派仅依赖 ConversationV4Gateway 与 postResponseOutbox 的 V4 RPC 方法。 */
export async function dispatchV4GatewayRequest(input: {
  requireGateway: () => ConversationV4Gateway;
  method: string;
  params: unknown;
  requestId: TCodeProtocolRequestId;
  setOutbox: (requestId: TCodeProtocolRequestId, batch: ServerPostResponseBatch) => void;
}): Promise<{ handled: true; result: unknown } | { handled: false }> {
  const { method, params, requestId, setOutbox, requireGateway } = input;
  switch (method) {
    case V4_METHODS.connectionFlow: {
      requireGateway().setConnectionFlowState(params);
      return { handled: true, result: {} };
    }
    case V4_METHODS.conversationSubscribe: {
      const gateway = requireGateway();
      const topic = (params as { topic?: unknown } | null)?.topic;
      let dispatch;
      if (typeof topic === "string" && parseSessionsIndexTopic(topic) !== null) {
        dispatch = await gateway.subscribeSessionsIndexReserved(params);
      } else if (typeof topic === "string" && parseWorkspaceConfigTopic(topic) !== null) {
        dispatch = await gateway.subscribeWorkspaceConfigReserved(params);
      } else {
        dispatch = await gateway.subscribeReserved(params);
      }
      if (dispatch.initialWires.length > 0) {
        setOutbox(requestId, {
          messages: dispatch.initialWires.map((wire) => ({
            method: V4_NOTIFICATIONS.conversationFrame,
            params: wire,
          })),
          commit: dispatch.commit,
        });
      }
      return { handled: true, result: { ack: dispatch.ack } };
    }
    case V4_METHODS.conversationResync: {
      const dispatch = requireGateway().resyncReserved(params);
      if (dispatch.initialWires.length > 0) {
        setOutbox(requestId, {
          messages: dispatch.initialWires.map((wire) => ({
            method: V4_NOTIFICATIONS.conversationFrame,
            params: wire,
          })),
          commit: dispatch.commit,
        });
      }
      return { handled: true, result: { ack: dispatch.ack } };
    }
    case V4_METHODS.conversationUnsubscribe: {
      requireGateway().unsubscribe(params);
      return { handled: true, result: {} };
    }
    case V4_METHODS.conversationRowsRange:
      return { handled: true, result: await requireGateway().rowsRange(params) };
    case V4_METHODS.conversationPlans:
      return { handled: true, result: await requireGateway().plans(params) };
    case V4_METHODS.backgroundBashOutput:
      return { handled: true, result: await requireGateway().backgroundBashOutput(params) };
    case V4_METHODS.conversationFileChanges:
      return { handled: true, result: await requireGateway().fileChanges(params) };
    case V4_METHODS.conversationFileRewindPreview:
      return { handled: true, result: await requireGateway().fileRewindPreview(params) };
    case V4_METHODS.conversationWorkflowRunEvents:
      return { handled: true, result: await requireGateway().workflowRunEvents(params) };
    case V4_METHODS.conversationWorkflowRuns:
      return { handled: true, result: await requireGateway().workflowRuns(params) };
    case V4_METHODS.conversationWorkflowRunArtifacts:
      return { handled: true, result: await requireGateway().workflowRunArtifacts(params) };
    case V4_METHODS.conversationWorkflowRunArtifactData:
      return { handled: true, result: await requireGateway().workflowRunArtifactData(params) };
    case V4_METHODS.conversationWorkflowRunArtifactRead:
      return { handled: true, result: await requireGateway().workflowRunArtifactRead(params) };
    case V4_METHODS.conversationWorkflowRunWorkspace:
      return { handled: true, result: await requireGateway().workflowRunWorkspace(params) };
    case V4_METHODS.conversationWorkflowRunNodeResult:
      return { handled: true, result: await requireGateway().workflowRunNodeResult(params) };
    case V4_METHODS.attachmentBegin:
      return { handled: true, result: await requireGateway().attachmentBegin(params) };
    case V4_METHODS.attachmentChunk:
      return { handled: true, result: await requireGateway().attachmentChunk(params) };
    case V4_METHODS.attachmentCommit:
      return { handled: true, result: await requireGateway().attachmentCommit(params) };
    case V4_METHODS.attachmentAbort:
      await requireGateway().attachmentAbort(params);
      return { handled: true, result: {} };
    case V4_METHODS.attachmentRead:
      return { handled: true, result: await requireGateway().attachmentRead(params) };
    case V4_METHODS.conversationAttachmentRead:
      return { handled: true, result: await requireGateway().conversationAttachmentRead(params) };
    case V4_METHODS.conversationAttachmentStat:
      return { handled: true, result: await requireGateway().conversationAttachmentStat(params) };
    case V4_METHODS.attachmentPreviewSource:
      return { handled: true, result: await requireGateway().attachmentPreviewSource(params) };
    case V4_METHODS.command:
      return { handled: true, result: requireGateway().handleCommand(params) };
    case V4_METHODS.commandsQuery:
      return { handled: true, result: requireGateway().queryCommands(params) };
    default:
      return { handled: false };
  }
}
