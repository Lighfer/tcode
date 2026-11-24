// 回归：受管 worktree 会话在 persistence 中保存 directory = path = worktreeCwd、
// projectID = projectIdFromDirectory(sourceRepo)；冷恢复与 fork 校验必须同时匹配
// 会话目录（workspacePath）与受管映射出的源仓库目录（projectDirectory），
// 且继续拒绝跨工作区目录冒用与伪造 projectDirectory。
import assert from "node:assert/strict";
import test from "node:test";
import {
  PROJECT_IDENTITY_UPGRADE_ENTRY,
  type ProjectId,
  type SessionEntryInfo,
  type SessionId,
  type SessionInfo,
  type SessionStorePort,
} from "@tcode/contracts";
import type { AgentRuntimeInternal } from "../internal.js";
import { projectIdFromDirectory } from "./project.js";
import {
  ensureSessionProjectIdentity,
  readRuntimeSessionProjectIdentity,
} from "./project-identity-upgrade.js";

const SOURCE_REPO = "/workspace/projects/test-repo";
const WORKTREE_CWD = "/home/user/.tcode/worktrees/e0ae/test-repo";
const OTHER_DIR = "/workspace/projects/other-repo";
const SESSION_ID = "session_wt_cold_1" as SessionId;

function createSessionInfo(overrides: Partial<SessionInfo> = {}): SessionInfo {
  return {
    id: SESSION_ID,
    projectID: projectIdFromDirectory(SOURCE_REPO),
    slug: "worktree-task",
    directory: WORKTREE_CWD,
    path: WORKTREE_CWD,
    taskType: "interactive",
    title: "worktree task",
    version: "1",
    time: { created: 100, updated: 200 },
    ...overrides,
  };
}

function createFakeStore(initialSession: SessionInfo): SessionStorePort {
  let current: SessionInfo = { ...initialSession };
  const entries: SessionEntryInfo[] = [];
  return {
    getSession: async (id) => (id === current.id ? { ...current } : null),
    sessionEntries: async (query) =>
      entries.filter(
        (entry) =>
          (!query.type || entry.type === query.type) && entry.sessionID === query.sessionID,
      ),
    rebindSessionProjectIdentity: async (input) => {
      if (
        input.sessionID !== current.id ||
        input.expectedProjectID !== current.projectID ||
        (input.expectedWorkspaceID ?? undefined) !== (current.workspaceID ?? undefined) ||
        input.expectedDirectory !== current.directory ||
        (input.expectedPath ?? undefined) !== (current.path ?? undefined)
      ) {
        return false;
      }
      current = { ...current, projectID: input.projectID };
      entries.push({
        id: `${input.sessionID}:project-identity-v2`,
        sessionID: input.sessionID,
        type: PROJECT_IDENTITY_UPGRADE_ENTRY,
        timeCreated: 1,
        timeUpdated: 1,
        data: {
          version: 2,
          fromProjectID: input.expectedProjectID,
          projectID: input.projectID,
          legacyModeSource: "unverified",
          migratedAt: 1,
          executionStateBoundary: null,
        },
      });
      return true;
    },
  } as unknown as SessionStorePort;
}

test("ensureSessionProjectIdentity 接受受管 worktree 会话（workspacePath=worktreeCwd 且 projectDirectory=sourceRepo）", async () => {
  const session = createSessionInfo();
  const store = createFakeStore(session);

  const verified = await ensureSessionProjectIdentity(store, session, {
    workspacePath: WORKTREE_CWD,
    projectDirectory: SOURCE_REPO,
  });

  assert.equal(verified.projectID, projectIdFromDirectory(SOURCE_REPO));
});

test("ensureSessionProjectIdentity 在未传入 projectDirectory 时继续拒绝 directory=worktreeCwd 与 projectID=sourceRepo 的不一致状态", async () => {
  const session = createSessionInfo();
  const store = createFakeStore(session);

  await assert.rejects(
    () =>
      ensureSessionProjectIdentity(store, session, {
        workspacePath: WORKTREE_CWD,
      }),
    (error: { context?: { reason?: string } }) =>
      error?.context?.reason === "session_project_identity_mismatch",
  );
});

test("ensureSessionProjectIdentity 仍拒绝目录不匹配或伪造 projectDirectory", async () => {
  const session = createSessionInfo();
  const store = createFakeStore(session);

  await assert.rejects(
    () =>
      ensureSessionProjectIdentity(store, session, {
        workspacePath: OTHER_DIR,
        projectDirectory: SOURCE_REPO,
      }),
    (error: { context?: { reason?: string } }) =>
      error?.context?.reason === "session_project_identity_mismatch",
  );

  await assert.rejects(
    () =>
      ensureSessionProjectIdentity(store, session, {
        workspacePath: WORKTREE_CWD,
        projectDirectory: OTHER_DIR,
      }),
    (error: { context?: { reason?: string } }) =>
      error?.context?.reason === "session_project_identity_mismatch",
  );
});

test("ensureSessionProjectIdentity 在远程 workspaceIdentity 存在时忽略 projectDirectory", async () => {
  const remoteId = "remote:ssh:example:22:user:/repo";
  const remoteSession = createSessionInfo({
    directory: "/repo",
    path: "/repo",
    workspaceID: remoteId,
    projectID: projectIdFromDirectory("/repo", remoteId),
  });
  const store = createFakeStore(remoteSession);

  const verified = await ensureSessionProjectIdentity(store, remoteSession, {
    workspacePath: "/repo",
    workspaceIdentity: remoteId,
    projectDirectory: OTHER_DIR,
  });

  assert.equal(verified.projectID, projectIdFromDirectory("/repo", remoteId));
});

test("ensureSessionProjectIdentity 升级受管 worktree 的旧版 v1 projectID 时迁移到 sourceRepo", async () => {
  const legacySession = createSessionInfo({
    projectID: "legacy_proj_1" as ProjectId,
  });
  const store = createFakeStore(legacySession);

  const upgraded = await ensureSessionProjectIdentity(store, legacySession, {
    workspacePath: WORKTREE_CWD,
    projectDirectory: SOURCE_REPO,
  });

  assert.equal(upgraded.projectID, projectIdFromDirectory(SOURCE_REPO));
});

test("readRuntimeSessionProjectIdentity 将 runtime.config.projectDirectory 透传给校验", async () => {
  const session = createSessionInfo();
  const store = createFakeStore(session);
  const runtime = {
    sessionId: SESSION_ID,
    sessionStore: store,
    sessionPersisted: true,
    workspaceRoot: WORKTREE_CWD,
    config: {
      workspacePath: WORKTREE_CWD,
      projectDirectory: SOURCE_REPO,
    },
  } as unknown as AgentRuntimeInternal;

  const owned = await readRuntimeSessionProjectIdentity(runtime);
  assert.equal(owned?.projectID, projectIdFromDirectory(SOURCE_REPO));
});
