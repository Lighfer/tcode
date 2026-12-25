import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import test from "node:test";
import { createGitCommandProvider } from "../src/git/providers/gitCommandProvider.js";
import { createGitCliRepo } from "../src/git/repo/gitCliRepo.js";

const execFileAsync = promisify(execFile);

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync("git", args, { cwd, windowsHide: true });
  return stdout;
}

test("包含 Git pathspec 元字符的单文件 diff、暂存、提交、撤销与忽略判断都只作用于字面路径", async (t) => {
  const provider = createGitCommandProvider();
  if (!(await provider.resolveGitBinary())) {
    t.skip("当前环境没有 Git");
    return;
  }
  const repo = createGitCliRepo({ commandProvider: provider });
  const directory = await mkdtemp(join(tmpdir(), "tcode-git-literal-pathspec-"));
  const repoRoot = join(directory, "repo");
  const selectedPage = join(repoRoot, "app", "[id]", "page.tsx");
  const siblingPage = join(repoRoot, "app", "i", "page.tsx");
  const selectedText = join(repoRoot, "a[1].txt");
  const siblingText = join(repoRoot, "a1.txt");
  const ignoredPath = join(repoRoot, "ignored[id].txt");

  try {
    await mkdir(join(repoRoot, "app", "[id]"), { recursive: true });
    await mkdir(join(repoRoot, "app", "i"), { recursive: true });
    await writeFile(selectedPage, "selected-page-v1\n");
    await writeFile(siblingPage, "sibling-page-v1\n");
    await writeFile(selectedText, "selected-v1\n");
    await writeFile(siblingText, "sibling-v1\n");
    await writeFile(join(repoRoot, ".gitignore"), "ignored\\[id\\].txt\r\n");
    await git(repoRoot, ["init", "-q"]);
    await git(repoRoot, ["config", "user.email", "test@example.com"]);
    await git(repoRoot, ["config", "user.name", "Test"]);
    await git(repoRoot, ["add", "--", "."]);
    await git(repoRoot, ["commit", "-q", "-m", "init"]);

    await writeFile(selectedPage, "selected-page-v2\n");
    await writeFile(siblingPage, "sibling-page-v2\n");
    await writeFile(selectedText, "selected-v2\n");
    await writeFile(siblingText, "sibling-v2\n");
    await writeFile(ignoredPath, "ignored\n");

    const selectedPageDiff = await repo.getDiff({
      workspacePath: repoRoot,
      path: selectedPage,
      staged: false,
      sourceId: "unstaged",
    });
    assert.match(selectedPageDiff.patch ?? "", /selected-page-v2/);
    assert.doesNotMatch(selectedPageDiff.patch ?? "", /sibling-page-v2/);

    await repo.stage(repoRoot, [selectedPage]);
    let entries = (await repo.getStatus(repoRoot)).entries;
    assert.equal(entries.find((entry) => entry.path === "app/[id]/page.tsx")?.x, "M");
    assert.equal(entries.find((entry) => entry.path === "app/i/page.tsx")?.x, ".");
    const stagedPageDiff = await repo.getDiff({
      workspacePath: repoRoot,
      path: selectedPage,
      staged: true,
      sourceId: "staged",
    });
    assert.match(stagedPageDiff.patch ?? "", /selected-page-v2/);
    assert.doesNotMatch(stagedPageDiff.patch ?? "", /sibling-page-v2/);

    await repo.unstage(repoRoot, [selectedPage]);
    entries = (await repo.getStatus(repoRoot)).entries;
    assert.equal(entries.find((entry) => entry.path === "app/[id]/page.tsx")?.x, ".");
    assert.equal(entries.find((entry) => entry.path === "app/i/page.tsx")?.x, ".");

    await repo.stage(repoRoot, [selectedText]);
    await repo.commit(repoRoot, "selected staged only", [selectedText], { stagedOnly: true });
    const selectedCommitFiles = await git(repoRoot, ["show", "--name-only", "--format=", "HEAD"]);
    assert.deepEqual(selectedCommitFiles.trim().split(/\r?\n/), ["a[1].txt"]);
    entries = (await repo.getStatus(repoRoot)).entries;
    assert.equal(entries.find((entry) => entry.path === "a1.txt")?.x, ".");
    assert.equal(entries.find((entry) => entry.path === "a1.txt")?.y, "M");

    await writeFile(selectedText, "selected-v3\n");
    await writeFile(siblingText, "sibling-v3\n");
    await repo.discard(repoRoot, [selectedText], false);
    assert.equal(await readFile(selectedText, "utf8"), "selected-v2\n");
    assert.equal(await readFile(siblingText, "utf8"), "sibling-v3\n");

    await repo.stage(repoRoot, [siblingText]);
    await writeFile(siblingText, "sibling-v4\n");
    await repo.discard(repoRoot, [siblingText], true);
    assert.equal(await readFile(siblingText, "utf8"), "sibling-v1\n");
    entries = (await repo.getStatus(repoRoot)).entries;
    assert.equal(
      entries.some((entry) => entry.path === "a1.txt"),
      false,
      "暂存和工作区一起恢复后 a1.txt 应完全干净",
    );

    await writeFile(selectedText, "selected-v3\n");
    await writeFile(siblingText, "sibling-v3\n");
    await repo.commit(repoRoot, "literal commit path", [selectedText]);
    const literalCommitFiles = await git(repoRoot, ["show", "--name-only", "--format=", "HEAD"]);
    assert.deepEqual(literalCommitFiles.trim().split(/\r?\n/), ["a[1].txt"]);
    assert.equal(await git(repoRoot, ["show", "HEAD:a[1].txt"]), "selected-v3\n");
    assert.equal(await readFile(siblingText, "utf8"), "sibling-v3\n");
    entries = (await repo.getStatus(repoRoot)).entries;
    assert.equal(entries.find((entry) => entry.path === "a1.txt")?.y, "M");

    assert.deepEqual(await repo.getIgnoredPaths(repoRoot, [ignoredPath]), [ignoredPath]);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
