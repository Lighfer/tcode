// 受管 worktree 的 Git 操作：唯一事实源是 `git worktree list --porcelain` 与受管目录布局。
import { randomBytes } from "node:crypto";
import { mkdir, realpath, rm, rmdir, stat, writeFile } from "node:fs/promises";
import { basename, dirname, join, relative, sep } from "node:path";
import type {
  CreateManagedWorktreeRequest,
  CreateManagedWorktreeResult,
  ListManagedWorktreesRequest,
  ListManagedWorktreesResult,
  ManagedWorktreeInfo,
  ManagedWorktreeStartRefs,
  PruneWorktreesRequest,
  RemoveManagedWorktreeRequest,
  RemoveManagedWorktreeResult,
} from "@tcode/shared";
import {
  MANAGED_WORKTREE_SPOTLIGHT_MARKER,
  isSamePath,
  managedWorktreeDirectoryName,
  parseManagedWorktreePath,
  resolveManagedWorktreeRoot,
} from "@tcode/shared/managed-worktree";
import { createServiceLogger } from "#src/logger/serviceLogger.js";
import { normalizeGitPath } from "../config.js";
import type { GitCommandProvider } from "../providers/gitCommandProvider.js";
import type { GitWorktreeCreateOptions, GitWorktreeRepo } from "./contract.js";
import {
  WORKTREE_INCLUDE_FILE,
  applyCarriedWorktreeChanges,
  copyIncludedWorktreeFiles,
  createWorktreeGitRunner,
  parseWorktreeListPorcelain,
  pathExists,
  readCarriedWorktreeChanges,
  realpathOr,
  stderrDetail,
  worktreeFailure,
  type CarriedWorktreeChanges,
  type PorcelainWorktree,
} from "./gitWorktreeFiles.js";

export { WORKTREE_INCLUDE_FILE, parseWorktreeListPorcelain };

const log = createServiceLogger("git-worktree");
const WORKTREE_ADD_TIMEOUT_MS = 10 * 60_000;
const WORKTREE_REMOVE_TIMEOUT_MS = 5 * 60_000;
const MAX_BUCKET_ATTEMPTS = 64;
const BUCKET_BYTES = 2;
const GIT_DIRNAME = ".git";
const HEAD_REF = "HEAD";

interface SourceRepository {
  checkoutRoot: string;
  sourceRoot: string;
  relativeCwd: string;
}

export function createGitWorktreeRepo(options: {
  commandProvider: GitCommandProvider;
  /** 数据根目录（与 CLI 一致：TCODE_DATA_BASE_DIR 优先，否则 homedir）。 */
  dataBaseDir: () => string;
  platform?: NodeJS.Platform;
}): GitWorktreeRepo {
  const run = createWorktreeGitRunner(options.commandProvider);
  const platform = options.platform ?? process.platform;

  async function rollback(sourceRoot: string, bucketDir: string, worktreeRoot: string) {
    await run(
      sourceRoot,
      ["worktree", "remove", "--force", worktreeRoot],
      WORKTREE_REMOVE_TIMEOUT_MS,
    );
    await rm(bucketDir, { recursive: true, force: true });
    await run(sourceRoot, ["worktree", "prune"]);
  }

  function managedRoot(): string {
    return resolveManagedWorktreeRoot(options.dataBaseDir());
  }

  async function resolveSourceRepository(sourcePath: string): Promise<SourceRepository | null> {
    const realSource = await realpathOr(sourcePath);
    const result = await run(realSource, [
      "rev-parse",
      "--path-format=absolute",
      "--show-toplevel",
      "--git-common-dir",
    ]);
    if (result.exitCode !== 0) return null;
    const [toplevel, commonDir] = result.stdout.split(/\r?\n/).filter(Boolean);
    if (!toplevel || !commonDir) return null;
    const checkoutRoot = await realpathOr(toplevel);
    const realCommon = await realpathOr(commonDir);
    if (basename(realCommon) !== GIT_DIRNAME) return null;
    return {
      checkoutRoot,
      sourceRoot: dirname(realCommon),
      relativeCwd: relative(checkoutRoot, realSource),
    };
  }

  async function listPorcelain(sourceRoot: string): Promise<PorcelainWorktree[] | null> {
    const result = await run(sourceRoot, ["worktree", "list", "--porcelain", "-z"]);
    if (result.exitCode !== 0) return null;
    return parseWorktreeListPorcelain(result.stdout);
  }

  async function isDirty(worktreeRoot: string): Promise<boolean | null> {
    const status = await run(worktreeRoot, [
      "status",
      "--porcelain",
      "-z",
      "--untracked-files=normal",
    ]);
    return status.exitCode === 0 ? status.stdout.length > 0 : null;
  }

  async function toManagedInfo(
    record: PorcelainWorktree,
    sourceRoot: string,
    realManagedRoot: string,
  ): Promise<ManagedWorktreeInfo | null> {
    if (record.bare) return null;
    const exists = !record.prunable && (await pathExists(record.path));
    const candidate = exists ? await realpathOr(record.path) : record.path;
    const parts = parseManagedWorktreePath(realManagedRoot, candidate);
    if (!parts || parts.relativePath !== "") return null;
    if (exists) {
      const dotGit = await stat(join(candidate, GIT_DIRNAME)).catch(() => null);
      if (!dotGit?.isFile()) return null;
    }
    return {
      path: candidate,
      bucket: parts.bucket,
      sourceRoot,
      head: exists ? record.head : null,
      branchName: exists ? record.branchName : null,
      state: exists ? "ok" : "missing",
      dirty: exists ? await isDirty(candidate) : null,
    };
  }

  async function list(request: ListManagedWorktreesRequest): Promise<ListManagedWorktreesResult> {
    const source = await resolveSourceRepository(request.sourcePath);
    if (!source) return { sourceRoot: null, worktrees: [] };
    const root = managedRoot();
    if (!(await pathExists(root))) return { sourceRoot: source.sourceRoot, worktrees: [] };
    const realManagedRoot = await realpathOr(root);
    const records = (await listPorcelain(source.sourceRoot)) ?? [];
    const worktrees: ManagedWorktreeInfo[] = [];
    for (const record of records) {
      const info = await toManagedInfo(record, source.sourceRoot, realManagedRoot);
      if (info) worktrees.push(info);
    }
    return { sourceRoot: source.sourceRoot, worktrees };
  }

  async function ensureManagedRoot(): Promise<string> {
    const root = managedRoot();
    await mkdir(root, { recursive: true });
    if (platform === "darwin") {
      const marker = join(root, MANAGED_WORKTREE_SPOTLIGHT_MARKER);
      if (!(await pathExists(marker))) await writeFile(marker, "");
    }
    return await realpath(root);
  }

  async function allocateBucket(realManagedRoot: string): Promise<string | null> {
    for (let attempt = 0; attempt < MAX_BUCKET_ATTEMPTS; attempt += 1) {
      const bucketDir = join(realManagedRoot, randomBytes(BUCKET_BYTES).toString("hex"));
      try {
        await mkdir(bucketDir);
        return bucketDir;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      }
    }
    return null;
  }

  async function create(
    request: CreateManagedWorktreeRequest,
    createOptions: GitWorktreeCreateOptions = {},
  ): Promise<CreateManagedWorktreeResult> {
    const emit = (text: string) => createOptions.onOutput?.(text);
    emit("[info] Starting worktree creation\n");
    const source = await resolveSourceRepository(request.sourcePath);
    if (!source) return worktreeFailure("not-repository");
    if (request.carryChanges && request.startRef?.trim())
      return worktreeFailure("invalid-start-ref");
    const startRef = request.startRef?.trim() || HEAD_REF;
    const resolved = await run(source.checkoutRoot, [
      "rev-parse",
      "--verify",
      "--quiet",
      "--end-of-options",
      `${startRef}^{commit}`,
    ]);
    const commit = resolved.stdout.trim();
    if (resolved.exitCode !== 0 || !commit) return worktreeFailure("invalid-start-ref", startRef);
    if (source.relativeCwd) {
      const treePath = `${commit}:${normalizeGitPath(source.relativeCwd.split(sep).join("/"))}`;
      const kind = await run(source.checkoutRoot, ["cat-file", "-t", treePath]);
      if (kind.exitCode !== 0 || kind.stdout.trim() !== "tree") {
        return worktreeFailure("start-ref-missing-subdir", source.relativeCwd);
      }
    }
    let carried: CarriedWorktreeChanges | null = null;
    if (request.carryChanges) {
      try {
        carried = await readCarriedWorktreeChanges(run, source.checkoutRoot, commit);
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        emit(`[error] Failed to read uncommitted changes: ${detail}\n`);
        return worktreeFailure("carry-failed", detail);
      }
    }
    const realManagedRoot = await ensureManagedRoot();
    const bucketDir = await allocateBucket(realManagedRoot);
    if (!bucketDir) return worktreeFailure("bucket-exhausted");
    const worktreeRoot = join(bucketDir, managedWorktreeDirectoryName(source.sourceRoot));
    createOptions.onPathAllocated?.(worktreeRoot);
    const added = await run(
      source.checkoutRoot,
      ["worktree", "add", "--detach", worktreeRoot, commit],
      WORKTREE_ADD_TIMEOUT_MS,
      { onOutput: emit },
    );
    if (added.exitCode !== 0 || added.timedOut) {
      await rm(bucketDir, { recursive: true, force: true });
      await run(source.sourceRoot, ["worktree", "prune"]);
      log.warn(
        undefined,
        `worktree add failed source=${source.sourceRoot} bucket=${basename(bucketDir)}`,
      );
      return worktreeFailure("git-failed", stderrDetail(added));
    }
    const realWorktreeRoot = await realpath(worktreeRoot);
    emit(`Worktree created at ${realWorktreeRoot}\n`);
    if (carried) {
      try {
        await applyCarriedWorktreeChanges(
          run,
          source.checkoutRoot,
          bucketDir,
          realWorktreeRoot,
          carried,
        );
        emit(
          `Carried ${carried.count} changed file${carried.count === 1 ? "" : "s"} from ${source.checkoutRoot}\n`,
        );
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        emit(`[error] Failed to carry uncommitted changes: ${detail}\n`);
        await rollback(source.sourceRoot, bucketDir, realWorktreeRoot);
        return worktreeFailure("carry-failed", detail);
      }
    }
    try {
      const copied = await copyIncludedWorktreeFiles(run, source.sourceRoot, realWorktreeRoot);
      if (copied > 0)
        emit(`Copied ${copied} file${copied === 1 ? "" : "s"} from ${WORKTREE_INCLUDE_FILE}\n`);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      emit(`[error] Failed to copy ${detail}\n`);
      await rollback(source.sourceRoot, bucketDir, realWorktreeRoot);
      return worktreeFailure("copy-failed", detail);
    }
    log.info(
      undefined,
      `managed worktree created source=${source.sourceRoot} path=${realWorktreeRoot}`,
    );
    return {
      ok: true,
      worktree: {
        path: realWorktreeRoot,
        bucket: basename(bucketDir),
        sourceRoot: source.sourceRoot,
        head: commit,
        branchName: null,
        state: "ok",
        dirty: false,
      },
      cwd: source.relativeCwd ? join(realWorktreeRoot, source.relativeCwd) : realWorktreeRoot,
    };
  }

  async function resolveManagedWorktree(
    path: string,
  ): Promise<{ worktreeRoot: string; sourceRoot: string } | null> {
    const root = managedRoot();
    if (!(await pathExists(root))) return null;
    const parts = parseManagedWorktreePath(await realpathOr(root), await realpathOr(path));
    if (!parts || !(await pathExists(parts.worktreeRoot))) return null;
    const source = await resolveSourceRepository(parts.worktreeRoot);
    if (!source || !isSamePath(source.checkoutRoot, parts.worktreeRoot)) return null;
    const records = (await listPorcelain(source.sourceRoot)) ?? [];
    const registered = await Promise.all(records.map((record) => realpathOr(record.path)));
    if (!registered.some((registeredPath) => isSamePath(registeredPath, parts.worktreeRoot))) {
      return null;
    }
    return { worktreeRoot: parts.worktreeRoot, sourceRoot: source.sourceRoot };
  }

  async function remove(
    request: RemoveManagedWorktreeRequest,
  ): Promise<RemoveManagedWorktreeResult> {
    const managed = await resolveManagedWorktree(request.path);
    if (!managed || !isSamePath(managed.worktreeRoot, await realpathOr(request.path))) {
      return worktreeFailure("not-managed");
    }
    if (!request.force) {
      const status = await run(managed.worktreeRoot, [
        "status",
        "--porcelain",
        "-z",
        "--untracked-files=normal",
      ]);
      if (status.exitCode !== 0) return worktreeFailure("git-failed", stderrDetail(status));
      if (status.stdout.length > 0) return worktreeFailure("worktree-dirty");
    }
    const removed = await run(
      managed.sourceRoot,
      ["worktree", "remove", ...(request.force ? ["--force"] : []), managed.worktreeRoot],
      WORKTREE_REMOVE_TIMEOUT_MS,
    );
    if (removed.exitCode !== 0 || removed.timedOut) {
      return worktreeFailure("git-failed", stderrDetail(removed));
    }
    await rmdir(dirname(managed.worktreeRoot)).catch(() => undefined);
    log.info(
      undefined,
      `managed worktree removed source=${managed.sourceRoot} path=${managed.worktreeRoot}`,
    );
    return { ok: true };
  }

  async function prune(request: PruneWorktreesRequest): Promise<void> {
    const source = await resolveSourceRepository(request.sourcePath);
    if (!source) return;
    await run(source.sourceRoot, ["worktree", "prune"]);
  }

  async function listStartRefs(request: {
    sourcePath: string;
  }): Promise<ManagedWorktreeStartRefs | null> {
    const source = await resolveSourceRepository(request.sourcePath);
    if (!source) return null;
    const [headResult, branchResult, refsResult] = await Promise.all([
      run(source.checkoutRoot, ["rev-parse", "--verify", "--quiet", "HEAD"]),
      run(source.checkoutRoot, ["symbolic-ref", "--quiet", "--short", "HEAD"]),
      run(source.checkoutRoot, [
        "for-each-ref",
        "--format=%(refname)",
        "refs/heads",
        "refs/remotes",
      ]),
    ]);
    const sha = headResult.exitCode === 0 ? headResult.stdout.trim() : "";
    const localBranches: string[] = [];
    const remoteBranches: string[] = [];
    for (const ref of refsResult.stdout.split(/\r?\n/).filter(Boolean)) {
      if (ref.startsWith("refs/heads/")) localBranches.push(ref.slice("refs/heads/".length));
      else if (ref.startsWith("refs/remotes/") && !ref.endsWith("/HEAD"))
        remoteBranches.push(ref.slice("refs/remotes/".length));
    }
    return {
      head: sha
        ? {
            sha,
            branchName: branchResult.exitCode === 0 ? branchResult.stdout.trim() || null : null,
          }
        : null,
      localBranches,
      remoteBranches,
    };
  }

  return { list, create, remove, prune, resolveManagedWorktree, listStartRefs, isDirty };
}
