// 受管 worktree 已从磁盘删除时，isSameSessionWorkspacePath 对 storedPath 与 workspace.workspacePath
// 都必须透传 projectID，才能用持久化的 projectID 与项目归属匹配（并拒绝错配或非受管目录）。
import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, test } from "node:test";
import type { SessionId, SessionInfo } from "@tcode/contracts";
import { projectIdFromDirectory } from "../app/paths.js";
import type { TCodeProtocolAgentServerContext } from "./server-types.js";
import {
  resolvePersistedDirectorySession,
  validateSessionActivationWorkspace,
} from "./session-workspace-ownership.js";

const tempRoots: string[] = [];

afterEach(async () => {
  await Promise.all(tempRoots.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

function createOwnershipContext(
  dataBaseDir: string,
  storedSession?: SessionInfo | null,
): TCodeProtocolAgentServerContext {
  return {
    sessions: new Map(),
    deps: {
      cwd: dataBaseDir,
      env: {
        TCODE_DATA_BASE_DIR: dataBaseDir,
        TCODE_STORAGE_DIR: join(dataBaseDir, ".tcode"),
        TCODE_LOG_DIR: join(dataBaseDir, ".tcode", "cli", "log"),
        HOME: dataBaseDir,
        USERPROFILE: dataBaseDir,
      },
      sessionStore: {
        getSession: async () => storedSession ?? null,
      },
    },
  } as unknown as TCodeProtocolAgentServerContext;
}

function makeSessionInfo(id: string, directory: string, projectID: string): SessionInfo {
  return {
    id: id as SessionId,
    projectID,
    directory,
    path: directory,
    title: "worktree session",
    createdAt: new Date(100),
    updatedAt: new Date(200),
    mode: "build",
    model: "",
  } as unknown as SessionInfo;
}

test("已删除受管 worktree 在 projectID 匹配项目根时可通过归属校验，错配或越界路径则拒绝", async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "tcode-session-ownership-")));
  tempRoots.push(root);

  const dataBaseDir = join(root, "home");
  const projectPath = join(root, "projects", "demo-repo");
  const otherProjectPath = join(root, "projects", "other-repo");
  await mkdir(projectPath, { recursive: true });
  await mkdir(otherProjectPath, { recursive: true });

  // 两个均已从磁盘清理的受管 worktree 路径（路径不同，无法靠字符串相等短路径）。
  const storedRemovedWorktree = join(dataBaseDir, ".tcode", "worktrees", "1111", "demo-repo");
  const requestRemovedWorktree = join(dataBaseDir, ".tcode", "worktrees", "2222", "demo-repo");
  const validProjectId = projectIdFromDirectory(projectPath);
  const wrongProjectId = projectIdFromDirectory(otherProjectPath);

  const matchingSession = makeSessionInfo("ses-valid", storedRemovedWorktree, validProjectId);
  const matchingContext = createOwnershipContext(dataBaseDir, matchingSession);
  const worktreeWorkspace = {
    workspaceKey: projectPath,
    workspacePath: requestRemovedWorktree,
  };

  assert.equal(
    await resolvePersistedDirectorySession(
      matchingContext,
      matchingSession,
      worktreeWorkspace,
      false,
    ),
    matchingSession,
  );
  await validateSessionActivationWorkspace(matchingContext, "ses-valid", worktreeWorkspace);

  // projectID 属于其他项目时必须拒绝。
  const mismatchSession = makeSessionInfo("ses-mismatch", storedRemovedWorktree, wrongProjectId);
  const mismatchContext = createOwnershipContext(dataBaseDir, mismatchSession);
  assert.equal(
    await resolvePersistedDirectorySession(
      mismatchContext,
      mismatchSession,
      worktreeWorkspace,
      false,
    ),
    null,
  );
  await assert.rejects(
    validateSessionActivationWorkspace(mismatchContext, "ses-mismatch", worktreeWorkspace),
    /project\.session-lineage-invalid/,
  );

  // 非受管目录下的已删除路径即使 projectID 一致也不能伪造归属。
  const outsideRemovedPath = join(root, "unmanaged-removed-dir");
  assert.equal(
    await resolvePersistedDirectorySession(
      matchingContext,
      matchingSession,
      { workspaceKey: projectPath, workspacePath: outsideRemovedPath },
      false,
    ),
    null,
  );
});
