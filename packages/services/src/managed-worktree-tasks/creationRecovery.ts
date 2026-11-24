// 受管 worktree 创建记录状态类型与失败恢复/目录计算辅助逻辑。
import { randomUUID } from "node:crypto";
import { stat } from "node:fs/promises";
import {
  resolveWorkspaceKey,
  type CreateManagedWorktreeResult,
  type ManagedWorktreeCreation,
} from "@tcode/shared";
import { mapProjectRootsIntoWorktree } from "@tcode/shared/managed-worktree";
import { deriveSessionCreationId } from "@tcode/shared/node";
import {
  COMMAND_QUERY_UNAVAILABLE_REASON,
  type CommandAck,
  type CommandEnvelope,
  type CommandKey,
} from "@tcode/shared/tcode-protocol-v4";
import type { ManagedWorktreeServicePorts } from "#src/managed-worktree-tasks/ports.js";
import type { ManagedWorktreeWorkspace } from "./contract.js";
import { createServiceLogger } from "#src/logger/serviceLogger.js";

const log = createServiceLogger("managed-worktree");

export const COMMAND_UNCONFIRMED_ERROR = "worktree.command-unconfirmed";
export const WORKTREE_IN_USE_ERROR = "worktree.worktree-in-use";
export const SESSION_CLOSE_FAILED_ERROR = "worktree.session-close-failed";
export const REJECTED_ACTION_ERRORS: ReadonlySet<string> = new Set([
  COMMAND_UNCONFIRMED_ERROR,
  WORKTREE_IN_USE_ERROR,
  SESSION_CLOSE_FAILED_ERROR,
]);
export const SESSION_ID_PREFIX = "sess_";

export interface CreationState {
  record: ManagedWorktreeCreation;
  envelope: CommandEnvelope;
  sourcePath: string;
  workspaceIdentity?: string;
  created: Extract<CreateManagedWorktreeResult, { ok: true }> | null;
  sessionId: string;
  sentCommand: { key: CommandKey; sessionId: string } | null;
  commandId: string;
  localMode: boolean;
  running: boolean;
}

export function isAccepted(ack: CommandAck): boolean {
  return ack.status === "accepted" || ack.status === "duplicate";
}

export function startedSessionId(ack: CommandAck, expected: string): string {
  return ack.result?.type === "forkAssistant" || ack.result?.type === "createSession"
    ? ack.result.sessionId
    : expected;
}

export function sessionIdOf(envelope: CommandEnvelope): string | undefined {
  const value = (envelope.payload as { sessionId?: unknown } | null)?.sessionId;
  return typeof value === "string" && value ? value : undefined;
}

/**
 * 为受管 worktree 的新建任务（含失败重试与取消 worktree 后继续）派生预分配会话 ID，
 * 与 CLI `createSession` 的 `deriveSessionCreationId` 准入校验一致；`fork` 仍使用随机 childSessionId。
 */
export function resolveCreationSessionId(
  kind: ManagedWorktreeCreation["kind"],
  workspace: ManagedWorktreeWorkspace,
  command: { clientId: string; commandId: string },
): string {
  if (kind === "new-task") {
    return deriveSessionCreationId(
      resolveWorkspaceKey({
        workspacePath: workspace.workspacePath,
        ...(workspace.workspaceIdentity ? { workspaceIdentity: workspace.workspaceIdentity } : {}),
      }),
      command.clientId,
      command.commandId,
    );
  }
  return `${SESSION_ID_PREFIX}${randomUUID()}`;
}

export function creationWorkspaceOf(state: CreationState): ManagedWorktreeWorkspace {
  return {
    workspacePath: state.record.workspacePath,
    ...(state.workspaceIdentity ? { workspaceIdentity: state.workspaceIdentity } : {}),
  };
}

export async function explicitWorktreeDirectories(
  roots: ReadonlyArray<{ rootPath: string }>,
  placement: { sourceRoot: string; worktreeRoot: string; cwd: string },
): Promise<string[]> {
  const candidates = mapProjectRootsIntoWorktree(
    roots.map((root) => root.rootPath),
    placement,
  );
  const exists = await Promise.all(
    candidates.map((path) =>
      stat(path).then(
        (stats) => stats.isDirectory(),
        () => false,
      ),
    ),
  );
  return candidates.filter((_, index) => exists[index]);
}

export interface CreationRecoveryDeps {
  ports: ManagedWorktreeServicePorts;
  releaseCliSessionsUnder(
    projectId: string,
    workspacesInUse: readonly ManagedWorktreeWorkspace[],
    directory: string,
  ): Promise<{ released: string[]; busy: string[] }>;
  settleStarted(state: CreationState, sessionId: string): void;
}

export function createCreationRecoveryHelpers(deps: CreationRecoveryDeps) {
  async function unloadFailedSessionsIn(state: CreationState, worktreePath: string): Promise<void> {
    let cli: { released: string[]; busy: string[] };
    try {
      cli = await deps.releaseCliSessionsUnder(
        state.record.projectId,
        [{ workspacePath: state.record.workspacePath }],
        worktreePath,
      );
    } catch (error) {
      log.warn(undefined, "卸载残留 worktree 中的会话失败", {
        creationId: state.record.id,
        error: String(error),
      });
      throw new Error(SESSION_CLOSE_FAILED_ERROR);
    }
    if (cli.busy.length > 0) throw new Error(WORKTREE_IN_USE_ERROR);
  }

  async function discardWorktree(state: CreationState): Promise<boolean> {
    const release = (await deps.ports.repository()).releaseReservedTask({
      task: {
        workspacePath: state.record.workspacePath,
        ...(state.workspaceIdentity ? { workspaceIdentity: state.workspaceIdentity } : {}),
        taskId: state.sessionId,
      },
    });
    if (release === "kept") return false;
    const path = state.created?.worktree.path ?? state.record.worktreePath;
    if (!path) return true;
    await unloadFailedSessionsIn(state, path);
    const result = await deps.ports.git.remove({ path, force: true });
    if (!result.ok && result.error.code !== "not-managed")
      log.warn(undefined, "清理残留 worktree 失败，保留给管理弹窗处理", {
        creationId: state.record.id,
        code: result.error.code,
      });
    state.created = null;
    state.record.worktreePath = null;
    return true;
  }

  async function queryPreviousCommand(
    target: Parameters<ManagedWorktreeServicePorts["agent"]["queryCommandResult"]>[0],
  ) {
    try {
      return await deps.ports.agent.queryCommandResult(target);
    } catch (error) {
      log.warn(undefined, "查询会话命令结果失败", { error: String(error) });
      throw new Error(COMMAND_UNCONFIRMED_ERROR);
    }
  }

  async function resolvePreviousAttempt(state: CreationState): Promise<boolean> {
    const sent = state.sentCommand;
    if (!sent) return false;
    const result = await queryPreviousCommand({
      workspacePath: state.record.workspacePath,
      ...(state.workspaceIdentity ? { workspaceIdentity: state.workspaceIdentity } : {}),
      key: sent.key,
    });
    if (result !== "unknown" && isAccepted(result)) {
      deps.settleStarted(state, startedSessionId(result, sent.sessionId));
      return true;
    }
    if (result !== "unknown" && result.reasonCode === COMMAND_QUERY_UNAVAILABLE_REASON)
      throw new Error(COMMAND_UNCONFIRMED_ERROR);
    const release = (await deps.ports.repository()).releaseReservedTask({
      task: {
        workspacePath: state.record.workspacePath,
        ...(state.workspaceIdentity ? { workspaceIdentity: state.workspaceIdentity } : {}),
        taskId: state.sessionId,
      },
    });
    if (release === "kept") {
      deps.settleStarted(state, state.sessionId);
      return true;
    }
    if (!state.localMode && state.created)
      await unloadFailedSessionsIn(state, state.created.worktree.path);
    const nextCommandId = randomUUID();
    state.commandId = nextCommandId;
    state.sessionId = resolveCreationSessionId(state.record.kind, creationWorkspaceOf(state), {
      clientId: state.envelope.clientId,
      commandId: nextCommandId,
    });
    state.sentCommand = null;
    return false;
  }

  return { discardWorktree, resolvePreviousAttempt };
}
