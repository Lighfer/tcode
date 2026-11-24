// 集成回归：真实 git 源仓库 + 真实 linked worktree + 真 sqlite sessionStore，
// 验证 prepareAppProjectIdentity 与冷恢复路径在 worktree 会话重开时通过项目身份校验。
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, test } from "node:test";
import { promisify } from "node:util";
import { resolveWorkspaceHookTrustIdentityForWorkspace } from "@tcode/adapters/config";
import { createSqliteSessionStore } from "@tcode/adapters/storage";
import type { SessionId } from "@tcode/contracts";
import { projectIdFromDirectory } from "@tcode/core";
import { prepareAppProjectIdentity } from "./project-identity.js";
import type { TCodeAppOptions } from "./types.js";

const execFileAsync = promisify(execFile);
const tempRoots: string[] = [];

afterEach(async () => {
  await Promise.all(tempRoots.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function git(cwd: string, ...args: string[]): Promise<void> {
  await execFileAsync(
    "git",
    ["-c", "user.name=TCode Test", "-c", "user.email=test@example.com", ...args],
    { cwd },
  );
}

test("prepareAppProjectIdentity 在真 git worktree + sqlite 会话冷恢复时通过项目身份校验", async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "tcode-proj-id-wt-")));
  tempRoots.push(root);
  const sourceRepo = join(root, "projects", "test-repo");
  const dataBaseDir = join(root, "home");
  const worktreeCwd = join(dataBaseDir, ".tcode", "worktrees", "e0ae", "test-repo");
  const env = { ...process.env, TCODE_DATA_BASE_DIR: dataBaseDir };

  await mkdir(sourceRepo, { recursive: true });
  await writeFile(join(sourceRepo, "README.md"), "repo\n");
  await git(sourceRepo, "init", "-q");
  await git(sourceRepo, "add", ".");
  await git(sourceRepo, "commit", "-q", "-m", "init");
  await mkdir(join(dataBaseDir, ".tcode", "worktrees", "e0ae"), { recursive: true });
  await git(sourceRepo, "worktree", "add", "-q", "--detach", worktreeCwd);

  const dbPath = join(root, "db.sqlite");
  const store = await createSqliteSessionStore({ dbPath });
  const sessionId = "session_wt_sqlite_resume" as SessionId;
  const expectedProjectID = projectIdFromDirectory(sourceRepo);

  try {
    await store.createSession({
      id: sessionId,
      projectID: expectedProjectID,
      slug: "worktree-task",
      directory: worktreeCwd,
      path: worktreeCwd,
      taskType: "interactive",
      title: "worktree task",
      version: "1",
      time: { created: 100, updated: 200 },
    });

    const resolvedTrustIdentity = await resolveWorkspaceHookTrustIdentityForWorkspace({
      workspacePath: worktreeCwd,
      env,
    });
    assert.equal(resolvedTrustIdentity, sourceRepo);

    const prepared = await prepareAppProjectIdentity({
      sessionStore: store,
      sessionId,
      workingDirectory: worktreeCwd,
      projectDirectory: resolvedTrustIdentity,
      options: {
        providerRegistry: {} as TCodeAppOptions["providerRegistry"],
        resume: true,
        sessionId,
        runtimeConfig: {
          workingDirectory: worktreeCwd,
          workspacePath: worktreeCwd,
        },
      },
    });
    assert.equal(prepared.projectID, expectedProjectID);
  } finally {
    store.close();
  }
});
