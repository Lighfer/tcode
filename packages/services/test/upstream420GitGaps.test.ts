import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, readdir, rm, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test, { type TestContext } from "node:test";
import { DEFAULT_GIT_OUTPUT_BYTES } from "../src/git/config.js";
import { createGitService } from "../src/git/gitService.js";
import { createGitCommandProvider } from "../src/git/providers/gitCommandProvider.js";
import { createGitCliRepo, GitBranchComparisonError } from "../src/git/repo/gitCliRepo.js";

interface GitCommandResult {
  stdout: Buffer;
  stderr: string;
  exitCode: number | null;
}

interface GitFixture {
  directory: string;
  repoRoot: string;
  baseBranch: string;
  repo: ReturnType<typeof createGitCliRepo>;
}

async function runGit(cwd: string, args: string[]): Promise<GitCommandResult> {
  return await new Promise<GitCommandResult>((resolvePromise, rejectPromise) => {
    const child = spawn("git", args, {
      cwd,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    child.stdout.on("data", (chunk: Buffer) => stdoutChunks.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => stderrChunks.push(chunk));
    child.once("error", rejectPromise);
    child.once("close", (exitCode) => {
      resolvePromise({
        stdout: Buffer.concat(stdoutChunks),
        stderr: Buffer.concat(stderrChunks).toString("utf8"),
        exitCode,
      });
    });
  });
}

async function git(cwd: string, args: string[]): Promise<string> {
  const result = await runGit(cwd, args);
  if (result.exitCode !== 0) {
    throw new Error(
      `git ${args.join(" ")} 失败：exitCode=${String(result.exitCode)} stderr=${result.stderr}`,
    );
  }
  return result.stdout.toString("utf8");
}

async function createGitFixture(t: TestContext): Promise<GitFixture | null> {
  const provider = createGitCommandProvider();
  if (!(await provider.resolveGitBinary())) {
    t.skip("当前环境没有 Git");
    return null;
  }

  const directory = await mkdtemp(join(tmpdir(), "tcode-git420-"));
  const repoRoot = join(directory, "repo");
  try {
    await mkdir(repoRoot, { recursive: true });
    await git(repoRoot, ["init", "-q"]);
    await git(repoRoot, ["config", "user.email", "test@example.com"]);
    await git(repoRoot, ["config", "user.name", "Test"]);
    await git(repoRoot, ["config", "core.autocrlf", "false"]);
    await git(repoRoot, ["config", "core.quotepath", "false"]);
    const baseBranch = (await git(repoRoot, ["symbolic-ref", "--short", "HEAD"])).trim();
    return {
      directory,
      repoRoot,
      baseBranch,
      repo: createGitCliRepo({ commandProvider: provider }),
    };
  } catch (error) {
    await rm(directory, { recursive: true, force: true });
    throw error;
  }
}

async function writeText(repoRoot: string, repoRelativePath: string, content: string) {
  const absolutePath = join(repoRoot, ...repoRelativePath.split("/"));
  await mkdir(dirname(absolutePath), { recursive: true });
  await writeFile(absolutePath, content, "utf8");
}

async function writeBinary(repoRoot: string, repoRelativePath: string, content: Buffer) {
  const absolutePath = join(repoRoot, ...repoRelativePath.split("/"));
  await mkdir(dirname(absolutePath), { recursive: true });
  await writeFile(absolutePath, content);
}

async function commitAll(repoRoot: string, message: string) {
  await git(repoRoot, ["add", "--", "."]);
  await git(repoRoot, ["commit", "-q", "-m", message]);
}

async function snapshotWorktree(root: string): Promise<Record<string, string>> {
  const snapshot: Record<string, string> = {};
  const walk = async (directory: string, prefix: string): Promise<void> => {
    const entries = await readdir(directory, { withFileTypes: true });
    entries.sort((left, right) => left.name.localeCompare(right.name));
    for (const entry of entries) {
      if (prefix.length === 0 && entry.name === ".git") {
        continue;
      }
      const absolutePath = join(directory, entry.name);
      const relativePath = prefix.length === 0 ? entry.name : `${prefix}/${entry.name}`;
      if (entry.isDirectory()) {
        await walk(absolutePath, relativePath);
      } else if (entry.isFile()) {
        snapshot[relativePath] = (await readFile(absolutePath)).toString("base64");
      }
    }
  };
  await walk(root, "");
  return snapshot;
}

function assertPatchLines(
  patch: string | null,
  repoRelativePath: string,
  expectedLines: readonly string[],
) {
  assert.equal(typeof patch, "string");
  const lines = patch.split("\n");
  assert.equal(lines[0], `diff --git a/${repoRelativePath} b/${repoRelativePath}`);
  assert.equal(lines.includes("diff --cc"), false);
  for (const expectedLine of expectedLines) {
    assert.ok(
      lines.includes(expectedLine),
      `差异缺少精确行 ${JSON.stringify(expectedLine)}：\n${patch}`,
    );
  }
}

async function readUnmergedStages(
  repoRoot: string,
  repoRelativePath: string,
): Promise<Array<{ stage: number; path: string }>> {
  const stdout = await git(repoRoot, [
    "ls-files",
    "--unmerged",
    "-z",
    "--",
    `:(top,literal)${repoRelativePath}`,
  ]);
  return stdout
    .split("\0")
    .filter(Boolean)
    .map((record) => {
      const tabIndex = record.indexOf("\t");
      const [mode, hash, stage] = record.slice(0, tabIndex).trim().split(/\s+/u);
      assert.ok(mode && hash && stage, `无法解析未合并索引记录：${record}`);
      return {
        path: record.slice(tabIndex + 1),
        stage: Number.parseInt(stage, 10),
      };
    });
}

test("分支对比展示相对共同基点的重命名、二进制和未跟踪文件", async (t) => {
  const fixture = await createGitFixture(t);
  if (!fixture) return;
  const { directory, repoRoot, baseBranch, repo } = fixture;
  const untrackedContent = "第一行\n第二行\n第三行";
  const untrackedPath = "notes/新建 文件.txt";
  try {
    await writeText(repoRoot, "rename-old.txt", "alpha\nbeta\ngamma\ndelta\n");
    await writeBinary(repoRoot, "binary.dat", Buffer.from([0, 1, 2, 3]));
    await commitAll(repoRoot, "base");

    await git(repoRoot, ["checkout", "-q", "-b", "feature"]);
    await git(repoRoot, ["mv", "rename-old.txt", "rename-new.txt"]);
    await writeBinary(repoRoot, "binary.dat", Buffer.from([0, 9, 8, 7]));
    await git(repoRoot, ["add", "--", "rename-new.txt", "binary.dat"]);
    await git(repoRoot, ["commit", "-q", "-m", "rename and binary"]);
    await writeText(repoRoot, untrackedPath, untrackedContent);
    await git(repoRoot, ["branch", `--set-upstream-to=${baseBranch}`, "feature"]);

    const comparison = await repo.getBranchComparison(repoRoot);
    assert.equal(comparison.baseRef, baseBranch);
    assert.equal(comparison.headRef, "feature");
    assert.equal(comparison.comparisonLabel, `feature -> ${baseBranch}`);
    assert.equal(comparison.truncation, null);

    const changesByPath = new Map(comparison.changes.map((change) => [change.path, change]));
    assert.deepEqual(
      [...changesByPath.keys()].sort(),
      ["binary.dat", untrackedPath, "rename-new.txt"].sort(),
    );
    assert.deepEqual(changesByPath.get("rename-new.txt"), {
      path: "rename-new.txt",
      originalPath: "rename-old.txt",
      kind: "renamed",
      added: 0,
      removed: 0,
    });
    assert.deepEqual(changesByPath.get("binary.dat"), {
      path: "binary.dat",
      originalPath: null,
      kind: "modified",
      added: 0,
      removed: 0,
    });
    assert.deepEqual(changesByPath.get(untrackedPath), {
      path: untrackedPath,
      originalPath: null,
      kind: "added",
      added: 3,
      removed: 0,
    });

    const binaryDiff = await repo.getDiff({
      workspacePath: repoRoot,
      path: join(repoRoot, "binary.dat"),
      sourceId: "branch",
    });
    assert.deepEqual(binaryDiff, {
      path: join(repoRoot, "binary.dat"),
      availability: "binary",
      patch: null,
      beforeContent: null,
      afterContent: null,
      summary: "Binary diff is not previewable.",
    });

    const untrackedDiff = await repo.getDiff({
      workspacePath: repoRoot,
      path: join(repoRoot, "notes", "新建 文件.txt"),
      sourceId: "branch",
    });
    assert.equal(untrackedDiff.availability, "patch");
    assert.equal(untrackedDiff.beforeContent, "");
    assert.equal(untrackedDiff.afterContent, untrackedContent);
    assert.equal(
      untrackedDiff.patch,
      [
        "--- /dev/null",
        `+++ b/${untrackedPath}`,
        "@@ -0,0 +1,3 @@",
        "+第一行",
        "+第二行",
        "+第三行",
        "\\ No newline at end of file",
        "",
      ].join("\n"),
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("分支对比在含通配符、空格与中文的字面子目录中只统计该目录", async (t) => {
  const fixture = await createGitFixture(t);
  if (!fixture) return;
  const { directory, repoRoot, baseBranch, repo } = fixture;
  const workspaceRelativePath = "branch [ab] 中文";
  const siblingRelativePath = "branch a 中文";
  const insidePath = `${workspaceRelativePath}/inside.txt`;
  const outsidePath = `${siblingRelativePath}/outside.txt`;
  const untrackedInsidePath = `${workspaceRelativePath}/new [x] 文件.txt`;
  const untrackedOutsidePath = `${siblingRelativePath}/new.txt`;
  try {
    await writeText(repoRoot, insidePath, "inside-base\n");
    await writeText(repoRoot, outsidePath, "outside-base\n");
    await commitAll(repoRoot, "base");

    await git(repoRoot, ["checkout", "-q", "-b", "feature"]);
    await writeText(repoRoot, insidePath, "inside-feature\n");
    await writeText(repoRoot, outsidePath, "outside-feature\n");
    await git(repoRoot, ["add", "--", insidePath, outsidePath]);
    await git(repoRoot, ["commit", "-q", "-m", "modify both directories"]);
    await writeText(repoRoot, untrackedInsidePath, "inside-new-1\ninside-new-2\n");
    await writeText(repoRoot, untrackedOutsidePath, "outside-new\n");
    await git(repoRoot, ["branch", `--set-upstream-to=${baseBranch}`, "feature"]);

    const rootComparison = await repo.getBranchComparison(repoRoot);
    const rootPaths = rootComparison.changes.map((change) => change.path);
    assert.ok(rootPaths.includes(insidePath));
    assert.ok(rootPaths.includes(outsidePath));
    assert.ok(rootPaths.includes(untrackedInsidePath));
    assert.ok(rootPaths.includes(untrackedOutsidePath));

    const workspacePath = join(repoRoot, "branch [ab] 中文");
    const repoScopedComparison = await repo.getBranchComparison(workspacePath);
    assert.equal(repoScopedComparison.resolution.workspaceInRepoPath, workspaceRelativePath);
    assert.equal(
      repoScopedComparison.changes.some((change) => change.path === outsidePath),
      false,
      "字面 pathspec 不应把相邻目录的已跟踪修改算入子目录对比",
    );

    const gitService = createGitService({ repo });
    const scopedComparison = await gitService.getBranchComparison({ workspacePath });
    assert.deepEqual(
      scopedComparison.changes
        .map((change) => ({
          repoRelativePath: change.repoRelativePath,
          workspaceRelativePath: change.workspaceRelativePath,
          kind: change.kind,
          section: change.section,
          added: change.added,
          removed: change.removed,
        }))
        .sort((left, right) => left.repoRelativePath.localeCompare(right.repoRelativePath)),
      [
        {
          repoRelativePath: insidePath,
          workspaceRelativePath: "inside.txt",
          kind: "modified",
          section: "branch",
          added: 1,
          removed: 1,
        },
        {
          repoRelativePath: untrackedInsidePath,
          workspaceRelativePath: "new [x] 文件.txt",
          kind: "added",
          section: "branch",
          added: 2,
          removed: 0,
        },
      ].sort((left, right) => left.repoRelativePath.localeCompare(right.repoRelativePath)),
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("分支对比超过 numstat 输出上限时保留完整记录并返回真实总数", async (t) => {
  const fixture = await createGitFixture(t);
  if (!fixture) return;
  const { directory, repoRoot, baseBranch, repo } = fixture;
  try {
    await writeText(repoRoot, "base.txt", "base\n");
    await commitAll(repoRoot, "base");
    await git(repoRoot, ["checkout", "-q", "-b", "feature"]);

    const largeDirectory = "large";
    const availableNameLength = Math.max(
      80,
      Math.min(200, 235 - repoRoot.length - largeDirectory.length - 2),
    );
    const prefixLength = "f-00000-".length;
    const fillerLength = Math.max(20, availableNameLength - prefixLength);
    const makeFileName = (index: number) =>
      `f-${String(index).padStart(5, "0")}-${"x".repeat(fillerLength)}`;
    const samplePath = `${largeDirectory}/${makeFileName(0)}`;
    const recordBytes = Buffer.byteLength(`1\t0\t${samplePath}\0`, "utf8");
    const fileCount = Math.ceil((DEFAULT_GIT_OUTPUT_BYTES + 64 * 1024) / recordBytes);

    const largeRoot = join(repoRoot, largeDirectory);
    await mkdir(largeRoot, { recursive: true });
    for (let start = 0; start < fileCount; start += 128) {
      const batchSize = Math.min(128, fileCount - start);
      await Promise.all(
        Array.from({ length: batchSize }, async (_, offset) => {
          await writeFile(join(largeRoot, makeFileName(start + offset)), "large-change\n", "utf8");
        }),
      );
    }
    await git(repoRoot, ["add", "--", largeDirectory]);
    await git(repoRoot, ["commit", "-q", "-m", "large change"]);
    await git(repoRoot, ["branch", `--set-upstream-to=${baseBranch}`, "feature"]);

    const comparison = await repo.getBranchComparison(repoRoot);
    assert.notEqual(comparison.truncation, null);
    assert.deepEqual(comparison.truncation, {
      limitBytes: DEFAULT_GIT_OUTPUT_BYTES,
      total: {
        files: fileCount,
        added: fileCount,
        removed: 0,
      },
    });
    assert.ok(comparison.changes.length > 100);
    assert.ok(comparison.changes.length < fileCount);
    assert.ok(comparison.changes.some((change) => change.path === samplePath));
    assert.equal(
      comparison.changes.some(
        (change) => change.path === `${largeDirectory}/${makeFileName(fileCount - 1)}`,
      ),
      false,
    );
    assert.equal(
      new Set(comparison.changes.map((change) => change.path)).size,
      comparison.changes.length,
    );
    for (const change of comparison.changes) {
      assert.equal(change.originalPath, null);
      assert.equal(change.kind, "added");
      assert.equal(change.added, 1);
      assert.equal(change.removed, 0);
      assert.equal(change.path.length, samplePath.length);
      assert.match(change.path, /^large\/f-\d{5}-x+$/u);
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("分支对比在没有共同历史时返回结构化 no-common-history 错误", async (t) => {
  const fixture = await createGitFixture(t);
  if (!fixture) return;
  const { directory, repoRoot, baseBranch, repo } = fixture;
  try {
    await writeText(repoRoot, "base.txt", "base\n");
    await commitAll(repoRoot, "base");
    await git(repoRoot, ["checkout", "-q", "--orphan", "unrelated"]);
    await git(repoRoot, ["rm", "-rf", "--", "."]);
    await writeText(repoRoot, "unrelated.txt", "unrelated\n");
    await commitAll(repoRoot, "unrelated");
    await git(repoRoot, ["branch", `--set-upstream-to=${baseBranch}`, "unrelated"]);

    await assert.rejects(
      () => repo.getBranchComparison(repoRoot),
      (error: unknown) => {
        assert.ok(error instanceof GitBranchComparisonError);
        assert.deepEqual(error.failure, {
          code: "no-common-history",
          branchName: "unrelated",
          trackingBranchName: baseBranch,
        });
        assert.equal(error.message, `branch has no common history with upstream ${baseBranch}`);
        return true;
      },
    );

    await assert.rejects(
      () =>
        repo.getDiff({
          workspacePath: repoRoot,
          path: join(repoRoot, "unrelated.txt"),
          sourceId: "branch",
        }),
      (error: unknown) => error instanceof GitBranchComparisonError,
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("冲突文件差异返回 diff --git、冲突两侧内容与二进制状态且不改变 index 和工作树", async (t) => {
  const fixture = await createGitFixture(t);
  if (!fixture) return;
  const { directory, repoRoot, baseBranch, repo } = fixture;
  const conflictDirectory = "冲突 [x] 目录";
  const modifyPath = `${conflictDirectory}/modify [id].txt`;
  const addAddPath = `${conflictDirectory}/add [id].txt`;
  const deleteModifyPath = "delete-modify 文件.txt";
  const binaryPath = "binary-delete-modify 文件.bin";
  const modifyOurs = "line-1\nours-modify\nline-3\n";
  const modifyWorktree =
    "line-1\n<<<<<<< HEAD\nours-modify\n=======\nincoming-modify\n>>>>>>> incoming\nline-3\n";
  const addAddOurs = "ours-add\n";
  const addAddWorktree = "<<<<<<< HEAD\nours-add\n=======\nincoming-add\n>>>>>>> incoming\n";
  const deleteModifyIncoming = "incoming-modified\n";
  const binaryIncoming = Buffer.from([0, 9, 8, 7, 6, 5]);
  try {
    await git(repoRoot, ["config", "merge.conflictStyle", "merge"]);
    await writeText(repoRoot, modifyPath, "line-1\nbase-modify\nline-3\n");
    await writeText(repoRoot, deleteModifyPath, "base-delete-modify\n");
    await writeBinary(repoRoot, binaryPath, Buffer.from([0, 1, 2, 3, 4]));
    await commitAll(repoRoot, "base");

    await git(repoRoot, ["checkout", "-q", "-b", "incoming"]);
    await writeText(repoRoot, modifyPath, "line-1\nincoming-modify\nline-3\n");
    await writeText(repoRoot, addAddPath, "incoming-add\n");
    await writeText(repoRoot, deleteModifyPath, deleteModifyIncoming);
    await writeBinary(repoRoot, binaryPath, binaryIncoming);
    await commitAll(repoRoot, "incoming changes");

    await git(repoRoot, ["checkout", "-q", "-b", "feature", baseBranch]);
    await writeText(repoRoot, modifyPath, modifyOurs);
    await writeText(repoRoot, addAddPath, addAddOurs);
    await unlink(join(repoRoot, ...deleteModifyPath.split("/")));
    await unlink(join(repoRoot, ...binaryPath.split("/")));
    await commitAll(repoRoot, "ours changes");

    const mergeResult = await runGit(repoRoot, ["merge", "--no-ff", "--no-edit", "incoming"]);
    assert.equal(mergeResult.exitCode, 1, "真实 git merge 应产生冲突并停留在未完成状态");

    assert.deepEqual(
      (await readUnmergedStages(repoRoot, modifyPath)).map((entry) => entry.stage),
      [1, 2, 3],
    );
    assert.deepEqual(
      (await readUnmergedStages(repoRoot, addAddPath)).map((entry) => entry.stage),
      [2, 3],
    );
    assert.deepEqual(
      (await readUnmergedStages(repoRoot, deleteModifyPath)).map((entry) => entry.stage),
      [1, 3],
    );
    assert.deepEqual(
      (await readUnmergedStages(repoRoot, binaryPath)).map((entry) => entry.stage),
      [1, 3],
    );
    assert.equal(await readFile(join(repoRoot, ...modifyPath.split("/")), "utf8"), modifyWorktree);
    assert.equal(await readFile(join(repoRoot, ...addAddPath.split("/")), "utf8"), addAddWorktree);
    assert.equal(
      await readFile(join(repoRoot, ...deleteModifyPath.split("/")), "utf8"),
      deleteModifyIncoming,
    );
    assert.deepEqual(await readFile(join(repoRoot, ...binaryPath.split("/"))), binaryIncoming);

    const indexBefore = await git(repoRoot, ["ls-files", "--stage", "-z"]);
    const statusBefore = await git(repoRoot, [
      "status",
      "--porcelain=v2",
      "-z",
      "--untracked-files=all",
    ]);
    const worktreeBefore = await snapshotWorktree(repoRoot);

    const status = await repo.getStatus(repoRoot);
    assert.deepEqual(
      status.entries
        .filter((entry) => entry.isConflicted)
        .map((entry) => entry.path)
        .sort(),
      [addAddPath, binaryPath, deleteModifyPath, modifyPath].sort(),
    );
    assert.deepEqual(status.conflictedStats.get(modifyPath), { added: 4, removed: 0 });
    assert.deepEqual(status.conflictedStats.get(addAddPath), { added: 4, removed: 0 });
    assert.deepEqual(status.conflictedStats.get(deleteModifyPath), { added: 1, removed: 0 });

    const modifyDiff = await repo.getDiff({
      workspacePath: repoRoot,
      path: join(repoRoot, ...modifyPath.split("/")),
      sourceId: "unstaged",
    });
    assert.equal(modifyDiff.availability, "patch");
    assert.equal(modifyDiff.beforeContent, modifyOurs);
    assert.equal(modifyDiff.afterContent, modifyWorktree);
    assertPatchLines(modifyDiff.patch, modifyPath, [
      `--- a/${modifyPath}\t`,
      `+++ b/${modifyPath}\t`,
      "+<<<<<<< HEAD",
      " ours-modify",
      "+=======",
      "+incoming-modify",
      "+>>>>>>> incoming",
    ]);

    const addAddDiff = await repo.getDiff({
      workspacePath: repoRoot,
      path: join(repoRoot, ...addAddPath.split("/")),
      sourceId: "unstaged",
    });
    assert.equal(addAddDiff.availability, "patch");
    assert.equal(addAddDiff.beforeContent, addAddOurs);
    assert.equal(addAddDiff.afterContent, addAddWorktree);
    assertPatchLines(addAddDiff.patch, addAddPath, [
      `--- a/${addAddPath}\t`,
      `+++ b/${addAddPath}\t`,
      "+<<<<<<< HEAD",
      " ours-add",
      "+=======",
      "+incoming-add",
      "+>>>>>>> incoming",
    ]);

    const deleteModifyDiff = await repo.getDiff({
      workspacePath: repoRoot,
      path: join(repoRoot, ...deleteModifyPath.split("/")),
      sourceId: "unstaged",
    });
    assert.equal(deleteModifyDiff.availability, "patch");
    assert.equal(deleteModifyDiff.beforeContent, null);
    assert.equal(deleteModifyDiff.afterContent, null);
    assertPatchLines(deleteModifyDiff.patch, deleteModifyPath, [
      "new file mode 100644",
      "--- /dev/null",
      `+++ b/${deleteModifyPath}\t`,
      "@@ -0,0 +1 @@",
      "+incoming-modified",
    ]);

    const binaryDiff = await repo.getDiff({
      workspacePath: repoRoot,
      path: join(repoRoot, ...binaryPath.split("/")),
      sourceId: "unstaged",
    });
    assert.deepEqual(binaryDiff, {
      path: join(repoRoot, ...binaryPath.split("/")),
      availability: "binary",
      patch: null,
      beforeContent: null,
      afterContent: null,
      summary: "Binary diff is not previewable.",
    });

    const indexAfter = await git(repoRoot, ["ls-files", "--stage", "-z"]);
    const statusAfter = await git(repoRoot, [
      "status",
      "--porcelain=v2",
      "-z",
      "--untracked-files=all",
    ]);
    const worktreeAfter = await snapshotWorktree(repoRoot);
    assert.equal(indexAfter, indexBefore, "查看冲突差异不得改变 index");
    assert.equal(statusAfter, statusBefore, "查看冲突差异不得改变未合并状态");
    assert.deepEqual(worktreeAfter, worktreeBefore, "查看冲突差异不得改变工作树");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
