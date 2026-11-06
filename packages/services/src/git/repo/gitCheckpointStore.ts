import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { withAtomicFileLock } from "../../fs/atomicFileUtils.js";
import { getAppConfigDir, getWorkspaceHash } from "../../paths.js";
import type { GitCheckpointMeta } from "@tcode/shared";

function isGitCheckpointMeta(value: unknown): value is GitCheckpointMeta {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const candidate = value as Partial<GitCheckpointMeta>;
  return (
    typeof candidate.checkpointId === "string" &&
    typeof candidate.workspacePath === "string" &&
    typeof candidate.repoRoot === "string" &&
    typeof candidate.workspaceInRepoPath === "string" &&
    typeof candidate.createdAt === "number" &&
    typeof candidate.refName === "string" &&
    typeof candidate.commitOid === "string" &&
    candidate.scope === "workspace"
  );
}

/** 当前工作区检查点的唯一目录算法，供显式项目数据清理复用，不包含原工作区文件。 */
export function getWorkspaceCheckpointDirectory(workspacePath: string, rootDir?: string): string {
  return join(rootDir ?? join(getAppConfigDir(), "checkpoints"), getWorkspaceHash(workspacePath));
}

/** 同hash目录外侧的跨Host资源锁，覆盖repo与manifest整个操作，清理目录不会删除锁。 */
export async function withWorkspaceCheckpointLock<T>(
  workspacePath: string,
  operation: () => Promise<T>,
  rootDir?: string,
): Promise<T> {
  const directory = getWorkspaceCheckpointDirectory(workspacePath, rootDir);
  await mkdir(dirname(directory), { recursive: true });
  return withAtomicFileLock(directory, operation);
}

/** 工作区检查点文件的持久化所有者；实例写队列按文件串行，目录算法与显式清理共用。 */
export class GitCheckpointStore {
  constructor(
    private readonly options?: {
      rootDir?: string;
    },
  ) {}

  private readonly writeChains = new Map<string, Promise<void>>();

  /** service持锁后调用本实例的IO；内部save/load不嵌套获取同一资源锁。 */
  withWorkspaceLock<T>(workspacePath: string, operation: () => Promise<T>): Promise<T> {
    return withWorkspaceCheckpointLock(workspacePath, operation, this.options?.rootDir);
  }

  private checkpointDir(workspacePath: string): string {
    return getWorkspaceCheckpointDirectory(workspacePath, this.options?.rootDir);
  }

  private checkpointFilePath(workspacePath: string, checkpointId: string): string {
    return join(this.checkpointDir(workspacePath), `${checkpointId}.json`);
  }

  private async waitForPendingWrite(filePath: string): Promise<void> {
    await this.writeChains.get(filePath)?.catch(() => {});
  }

  private enqueueWrite<T>(filePath: string, operation: () => Promise<T>): Promise<T> {
    const previous = this.writeChains.get(filePath) ?? Promise.resolve();
    const result = previous.catch(() => {}).then(operation);
    const completion = result.then(
      () => undefined,
      () => undefined,
    );
    this.writeChains.set(filePath, completion);
    void completion.finally(() => {
      if (this.writeChains.get(filePath) === completion) {
        this.writeChains.delete(filePath);
      }
    });
    return result;
  }

  private async writeManifestAtomic(filePath: string, meta: GitCheckpointMeta): Promise<void> {
    const tempPath = `${filePath}.${process.pid}.${Date.now().toString(36)}.${Math.random()
      .toString(36)
      .slice(2, 8)}.tmp`;
    await writeFile(tempPath, `${JSON.stringify(meta, null, 2)}\n`, "utf-8");
    await rename(tempPath, filePath);
  }

  async save(meta: GitCheckpointMeta): Promise<void> {
    const filePath = this.checkpointFilePath(meta.workspacePath, meta.checkpointId);
    await this.enqueueWrite(filePath, async () => {
      await mkdir(this.checkpointDir(meta.workspacePath), { recursive: true });
      await this.writeManifestAtomic(filePath, meta);
    });
  }

  async load(workspacePath: string, checkpointId: string): Promise<GitCheckpointMeta | null> {
    const filePath = this.checkpointFilePath(workspacePath, checkpointId);
    try {
      await this.waitForPendingWrite(filePath);
      const raw = await readFile(filePath, "utf-8");
      const parsed = JSON.parse(raw) as unknown;
      return isGitCheckpointMeta(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }

  async delete(workspacePath: string, checkpointId: string): Promise<void> {
    const filePath = this.checkpointFilePath(workspacePath, checkpointId);
    await this.enqueueWrite(filePath, async () => {
      await rm(filePath, { force: true });
    });
  }
}
