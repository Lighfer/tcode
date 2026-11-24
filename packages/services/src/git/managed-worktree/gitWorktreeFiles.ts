// 受管 worktree 的文件拷贝、porcelain 解析、fork 未提交改动迁移与诊断辅助函数。
import { constants as fsConstants } from "node:fs";
import { copyFile, lstat, mkdir, realpath, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { ManagedWorktreeErrorCode } from "@tcode/shared";
import type {
  GitCommandExecutionResult,
  GitCommandProvider,
} from "../providers/gitCommandProvider.js";
import { DEFAULT_GIT_COMMAND_TIMEOUT_MS, DEFAULT_GIT_OUTPUT_BYTES } from "../config.js";

/** 源仓库根目录中声明"新 worktree 需要拷贝哪些被忽略文件"的清单。 */
export const WORKTREE_INCLUDE_FILE = ".worktreeinclude";
const STDERR_DETAIL_LIMIT = 2_000;
const FILE_LIST_OUTPUT_BYTES = 32 * 1024 * 1024;
const FILE_LIST_TIMEOUT_MS = 2 * 60_000;
const CHECK_IGNORE_BATCH = 100;
const COPY_CONCURRENCY = 16;
const COPY_MODE = fsConstants.COPYFILE_EXCL | fsConstants.COPYFILE_FICLONE;
const CARRY_STAGED_PATCH = ".tcode-carry-staged.patch";
const CARRY_UNSTAGED_PATCH = ".tcode-carry-unstaged.patch";

export interface PorcelainWorktree {
  path: string;
  head: string | null;
  branchName: string | null;
  prunable: boolean;
  bare: boolean;
}

export class WorktreeCopyError extends Error {
  constructor(
    readonly relativePath: string,
    cause: unknown,
  ) {
    super(`${relativePath}: ${cause instanceof Error ? cause.message : String(cause)}`);
  }
}

export function worktreeFailure(code: ManagedWorktreeErrorCode, detail?: string) {
  return { ok: false as const, error: { code, ...(detail ? { detail } : {}) } };
}

export function stderrDetail(result: GitCommandExecutionResult): string {
  return (result.stderr || result.stdout).trim().slice(0, STDERR_DETAIL_LIMIT);
}

export async function pathExists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

export async function realpathOr(path: string): Promise<string> {
  try {
    return await realpath(path);
  } catch {
    return path;
  }
}

/** 解析 `git worktree list --porcelain -z`：字段以 NUL 分隔，记录之间多一个空字段。 */
export function parseWorktreeListPorcelain(output: string): PorcelainWorktree[] {
  const records: PorcelainWorktree[] = [];
  let current: PorcelainWorktree | null = null;
  for (const field of output.split("\0")) {
    if (field === "") {
      if (current) records.push(current);
      current = null;
      continue;
    }
    const spaceIndex = field.indexOf(" ");
    const key = spaceIndex < 0 ? field : field.slice(0, spaceIndex);
    const value = spaceIndex < 0 ? "" : field.slice(spaceIndex + 1);
    if (key === "worktree") {
      if (current) records.push(current);
      current = { path: value, head: null, branchName: null, prunable: false, bare: false };
      continue;
    }
    if (!current) continue;
    if (key === "HEAD") current.head = value || null;
    else if (key === "branch") current.branchName = value.replace(/^refs\/heads\//, "");
    else if (key === "prunable") current.prunable = true;
    else if (key === "bare") current.bare = true;
  }
  if (current) records.push(current);
  return records;
}

export type WorktreeGitRunner = (
  cwd: string,
  args: string[],
  timeoutMs?: number,
  extra?: { maxOutputBytes?: number; onOutput?: (text: string) => void },
) => Promise<GitCommandExecutionResult>;

export function createWorktreeGitRunner(commandProvider: GitCommandProvider): WorktreeGitRunner {
  return (cwd, args, timeoutMs = DEFAULT_GIT_COMMAND_TIMEOUT_MS, extra = {}) =>
    commandProvider.run({
      cwd,
      args,
      timeoutMs,
      maxOutputBytes: extra.maxOutputBytes ?? DEFAULT_GIT_OUTPUT_BYTES,
      ...(extra.onOutput ? { onOutput: ({ text }) => extra.onOutput?.(text) } : {}),
    });
}

async function listIncludedIgnoredFiles(
  run: WorktreeGitRunner,
  sourceRoot: string,
): Promise<string[]> {
  if (!(await pathExists(join(sourceRoot, WORKTREE_INCLUDE_FILE)))) return [];
  const candidates = await run(
    sourceRoot,
    ["ls-files", "--others", "--ignored", `--exclude-from=${WORKTREE_INCLUDE_FILE}`, "-z"],
    FILE_LIST_TIMEOUT_MS,
    { maxOutputBytes: FILE_LIST_OUTPUT_BYTES },
  );
  if (candidates.exitCode !== 0 || candidates.outputTruncated)
    throw new WorktreeCopyError(WORKTREE_INCLUDE_FILE, stderrDetail(candidates));
  const paths = candidates.stdout.split("\0").filter(Boolean);
  const ignored: string[] = [];
  for (let index = 0; index < paths.length; index += CHECK_IGNORE_BATCH) {
    const batch = paths.slice(index, index + CHECK_IGNORE_BATCH);
    const checked = await run(sourceRoot, ["check-ignore", "-z", "--", ...batch]);
    if (checked.exitCode === 1) continue;
    if (checked.exitCode !== 0)
      throw new WorktreeCopyError(WORKTREE_INCLUDE_FILE, stderrDetail(checked));
    ignored.push(...checked.stdout.split("\0").filter(Boolean));
  }
  return ignored;
}

async function assertNoSymlinkParent(worktreeRoot: string, relativePath: string): Promise<void> {
  let current = worktreeRoot;
  for (const segment of dirname(relativePath)
    .split(/[\\/]/)
    .filter((part) => part && part !== ".")) {
    current = join(current, segment);
    const info = await lstat(current).catch(() => null);
    if (!info) return;
    if (info.isSymbolicLink()) throw new Error("path passes through a symbolic link");
  }
}

async function copyOne(sourceRoot: string, worktreeRoot: string, relativePath: string) {
  const from = join(sourceRoot, relativePath);
  const info = await lstat(from).catch(() => null);
  if (!info?.isFile()) return false;
  try {
    await assertNoSymlinkParent(worktreeRoot, relativePath);
    const to = join(worktreeRoot, relativePath);
    await mkdir(dirname(to), { recursive: true });
    await copyFile(from, to, COPY_MODE);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") return false;
    throw new WorktreeCopyError(relativePath, error);
  }
}

export async function copyIncludedWorktreeFiles(
  run: WorktreeGitRunner,
  sourceRoot: string,
  worktreeRoot: string,
): Promise<number> {
  const paths = await listIncludedIgnoredFiles(run, sourceRoot);
  let copied = 0;
  let next = 0;
  const worker = async () => {
    while (next < paths.length) {
      const relativePath = paths[next++]!;
      if (await copyOne(sourceRoot, worktreeRoot, relativePath)) copied += 1;
    }
  };
  await Promise.all(Array.from({ length: Math.min(COPY_CONCURRENCY, paths.length) }, worker));
  return copied;
}

export interface CarriedWorktreeChanges {
  staged: string;
  unstaged: string;
  untracked: string[];
  count: number;
}

export async function readCarriedWorktreeChanges(
  run: WorktreeGitRunner,
  checkoutRoot: string,
  commit: string,
): Promise<CarriedWorktreeChanges> {
  const read = async (args: string[]) => {
    const result = await run(checkoutRoot, args, FILE_LIST_TIMEOUT_MS, {
      maxOutputBytes: FILE_LIST_OUTPUT_BYTES,
    });
    if (result.exitCode !== 0 || result.outputTruncated)
      throw new Error(`git ${args[0]} failed: ${stderrDetail(result) || "output too large"}`);
    return result.stdout;
  };
  const staged = await read(["diff", "--cached", "--binary", commit]);
  const unstaged = await read(["diff", "--binary"]);
  const changed = new Set([
    ...(await read(["diff", "--cached", "--name-only", "-z", commit])).split("\0"),
    ...(await read(["diff", "--name-only", "-z"])).split("\0"),
  ]);
  const untracked = (await read(["ls-files", "--others", "--exclude-standard", "-z"]))
    .split("\0")
    .filter(Boolean);
  for (const path of untracked) changed.add(path);
  changed.delete("");
  return { staged, unstaged, untracked, count: changed.size };
}

export async function applyCarriedWorktreeChanges(
  run: WorktreeGitRunner,
  checkoutRoot: string,
  bucketDir: string,
  worktreeRoot: string,
  changes: CarriedWorktreeChanges,
): Promise<void> {
  const apply = async (name: string, patch: string, args: string[]) => {
    if (!patch) return;
    const file = join(bucketDir, name);
    await writeFile(file, patch);
    try {
      const applied = await run(worktreeRoot, ["apply", ...args, "--binary", file]);
      if (applied.exitCode !== 0)
        throw new Error(`git apply failed: ${stderrDetail(applied) || applied.exitCode}`);
    } finally {
      await rm(file, { force: true });
    }
  };
  await apply(CARRY_STAGED_PATCH, changes.staged, ["--index"]);
  await apply(CARRY_UNSTAGED_PATCH, changes.unstaged, []);
  for (const path of changes.untracked) await copyOne(checkoutRoot, worktreeRoot, path);
}
