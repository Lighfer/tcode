// 受管 worktree 的失败恢复操作与查询/删除端口：从 service.ts 拆出以保持单文件 <= 400 行。
import { randomUUID } from "node:crypto";
import { isPathInside, isSamePath } from "@tcode/shared/managed-worktree";
import type {
  ManagedWorktreeCreation,
  ManagedWorktreeCreationSettlement,
  ManagedWorktreeError,
} from "@tcode/shared";
import type { ManagedWorktreeServicePorts } from "#src/managed-worktree-tasks/ports.js";
import { errorOf } from "#src/managed-worktree-tasks/removal.js";
import type {
  IManagedWorktreeService,
  ManagedWorktreeGroup,
  ManagedWorktreeWorkspace,
} from "./contract.js";
import {
  REJECTED_ACTION_ERRORS,
  creationWorkspaceOf,
  resolveCreationSessionId,
  type CreationState,
} from "./creationRecovery.js";

export interface WorktreeActionsDeps {
  ports: ManagedWorktreeServicePorts;
  creations: ReadonlyMap<string, CreationState>;
  requireState(creationId: string): CreationState;
  assertFailed(state: CreationState): void;
  requireProject(
    projectId: string,
  ): Promise<{ id: string; roots: ReadonlyArray<{ rootPath: string; isPrimary?: boolean }> }>;
  supports(target: ManagedWorktreeWorkspace): Promise<boolean>;
  run(state: CreationState): Promise<void>;
  sendLocal(state: CreationState): Promise<void>;
  fail(state: CreationState, error: ManagedWorktreeError): void;
  settle(state: CreationState, settlement: ManagedWorktreeCreationSettlement): void;
  settleStarted(state: CreationState, sessionId: string): void;
  snapshot(): ManagedWorktreeCreation[];
  resolvePreviousAttempt(state: CreationState): Promise<boolean>;
  discardWorktree(state: CreationState): Promise<boolean>;
  removeWorktree: IManagedWorktreeService["removeWorktree"];
}

export function createWorktreeActions(
  deps: WorktreeActionsDeps,
): Pick<
  IManagedWorktreeService,
  | "retryCreation"
  | "continueWithoutWorktree"
  | "dismissCreation"
  | "listCreations"
  | "listWorktrees"
  | "removeWorktree"
  | "pruneWorktrees"
  | "listStartRefs"
  | "isWorktreeAvailable"
  | "supportsWorktreeCwd"
> {
  const { ports } = deps;
  return {
    async retryCreation({ creationId }) {
      const state = deps.requireState(creationId);
      deps.assertFailed(state);
      state.running = true;
      try {
        if (await deps.resolvePreviousAttempt(state)) return;
      } finally {
        state.running = false;
      }
      if (!state.localMode) {
        await deps.run(state);
        return;
      }
      state.running = true;
      try {
        await deps.sendLocal(state);
      } catch (error) {
        deps.fail(
          state,
          errorOf("session-failed", error instanceof Error ? error.message : String(error)),
        );
      } finally {
        state.running = false;
      }
    },
    async continueWithoutWorktree({ creationId }) {
      const state = deps.requireState(creationId);
      deps.assertFailed(state);
      if (state.record.kind !== "new-task") throw new Error("worktree.invalid-command");
      state.running = true;
      try {
        if (await deps.resolvePreviousAttempt(state)) return;
        if (!(await deps.discardWorktree(state))) {
          deps.settleStarted(state, state.sessionId);
          return;
        }
        if (!state.localMode) {
          const nextCommandId = randomUUID();
          state.localMode = true;
          state.commandId = nextCommandId;
          state.sessionId = resolveCreationSessionId(
            state.record.kind,
            creationWorkspaceOf(state),
            { clientId: state.envelope.clientId, commandId: nextCommandId },
          );
        }
        await deps.sendLocal(state);
      } catch (error) {
        if (error instanceof Error && REJECTED_ACTION_ERRORS.has(error.message)) throw error;
        deps.fail(
          state,
          errorOf("session-failed", error instanceof Error ? error.message : String(error)),
        );
      } finally {
        state.running = false;
      }
    },
    async dismissCreation({ creationId }) {
      const state = deps.requireState(creationId);
      deps.assertFailed(state);
      state.running = true;
      try {
        if (await deps.resolvePreviousAttempt(state)) return;
        if (!(await deps.discardWorktree(state))) {
          deps.settleStarted(state, state.sessionId);
          return;
        }
      } finally {
        state.running = false;
      }
      deps.settle(state, {
        creationId,
        outcome: "dismissed",
        workspacePath: state.record.workspacePath,
        promptText: state.record.promptText,
      });
    },
    async listCreations() {
      return ports.isLocalHost ? deps.snapshot() : [];
    },
    async listWorktrees(params) {
      const project = await deps.requireProject(params.projectId);
      const repository = await ports.repository();
      const groups = new Map<string, ManagedWorktreeGroup>();
      const owned = [...deps.creations.values()]
        .map((state) => state.record.worktreePath)
        .filter((path): path is string => Boolean(path));
      for (const root of project.roots) {
        const listed = await ports.git.list({ sourcePath: root.rootPath }).catch(() => null);
        if (!listed?.sourceRoot || groups.has(listed.sourceRoot)) continue;
        groups.set(listed.sourceRoot, {
          sourceRoot: listed.sourceRoot,
          worktrees: listed.worktrees.map((worktree) => ({
            ...worktree,
            creating: owned.some((path) => isSamePath(path, worktree.path)),
            tasks: repository
              .listTasksByWorktree({ worktreeRoot: worktree.path })
              .map(({ taskId, workspacePath, workspaceIdentity, title, archived }) => ({
                taskId,
                workspacePath,
                ...(workspaceIdentity ? { workspaceIdentity } : {}),
                title,
                archived,
              })),
          })),
        });
      }
      return { groups: [...groups.values()] };
    },
    removeWorktree: deps.removeWorktree,
    async pruneWorktrees(params) {
      const project = await deps.requireProject(params.projectId);
      if (!project.roots.some((root) => isPathInside(params.sourceRoot, root.rootPath)))
        throw new Error("worktree.not-managed");
      await ports.git.prune({ sourcePath: params.sourceRoot });
    },
    async listStartRefs(params) {
      const project = await deps.requireProject(params.projectId);
      const primary = project.roots.find((root) => root.isPrimary)?.rootPath;
      return primary ? await ports.git.listStartRefs({ sourcePath: primary }) : null;
    },
    async isWorktreeAvailable(params) {
      if (!ports.isLocalHost) return true;
      return (await ports.git.resolveManagedWorktree(params.worktreeRoot)) !== null;
    },
    async supportsWorktreeCwd(params) {
      return await deps.supports(params);
    },
  };
}
