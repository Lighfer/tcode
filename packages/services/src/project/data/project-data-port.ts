// ProjectDataPort 的装配实现：会话与记忆交给 CLI（v4/storage/sessionData/*），
// 文件检查点由 Host 自己删除（它是 git checkpoint store 的写者）。
import { lstat, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import type {
  V4SessionDataMeasureResult,
  V4SessionDataParams,
  V4SessionDataPurgeResult,
} from "@tcode/shared/tcode-protocol-v4";
import { createServiceLogger } from "#src/logger/serviceLogger.js";
import type { ProjectDataPort, ProjectDataSession } from "#src/project/data/contract.js";

const log = createServiceLogger("project-data");
function failureCode(error: unknown): string {
  const code = error && typeof error === "object" && "code" in error ? error.code : undefined;
  if (typeof code === "string" && code.startsWith("session-data.")) return code;
  return error instanceof Error && error.message.startsWith("session-data.")
    ? error.message
    : "session-data.request-failed";
}

export interface ProjectSessionDataAgent {
  measure(params: V4SessionDataParams): Promise<V4SessionDataMeasureResult>;
  /** workspace 决定由哪个 Agent 进程执行：该 workspace 已有进程时交给它，否则交给管理面进程。 */
  purge(
    params: V4SessionDataParams & { workspace: { workspacePath: string } },
  ): Promise<V4SessionDataPurgeResult>;
}

/** 只统计普通文件；不跟随符号链接，缺失按 0。 */
async function directoryBytes(path: string): Promise<number> {
  let stats;
  try {
    stats = await lstat(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return 0;
    throw error;
  }
  if (stats.isFile()) return stats.size;
  if (!stats.isDirectory()) return 0;
  const entries = await readdir(path);
  const sizes = await Promise.all(entries.map((entry) => directoryBytes(join(path, entry))));
  return sizes.reduce((sum, bytes) => sum + bytes, 0);
}

export function createProjectDataPort(options: {
  agent: ProjectSessionDataAgent;
  checkpointDirectory(workspacePath: string): string;
  /** 由检查点持久化owner注入，锁覆盖CLI忙态裁决到manifest删除，不能在CLI返回后才获取。 */
  withCheckpointLock<T>(workspacePath: string, operation: () => Promise<T>): Promise<T>;
}): ProjectDataPort {
  const local = (paths: readonly string[]) => paths.map((workspacePath) => ({ workspacePath }));
  return {
    async measure({ sessions, directories }) {
      const [agent, checkpoints] = await Promise.all([
        options.agent.measure({
          sessionIds: sessions.map((session) => session.sessionId),
          directories: local(directories),
        }),
        Promise.all(directories.map((path) => directoryBytes(options.checkpointDirectory(path)))),
      ]);
      const memory = new Map(agent.memory.map((entry) => [entry.workspacePath, entry.bytes]));
      return {
        sessions: agent.sessions,
        directories: directories.map((path, index) => ({
          path,
          memoryBytes: memory.get(path) ?? 0,
          checkpointBytes: checkpoints[index]!,
        })),
      };
    },

    async purgeSessions(sessions) {
      // 曾按会话 cwd 分组并选进程；worktree 任务的 cwd 是 worktree，没有对应进程，
      // 会话属于归属 workspace 的进程，避免删除被交给管理面进程误判运行态或漏清索引。
      const byWorkspace = new Map<string, ProjectDataSession[]>();
      for (const session of sessions)
        byWorkspace.set(session.workspacePath, [
          ...(byWorkspace.get(session.workspacePath) ?? []),
          session,
        ]);
      const result: Awaited<ReturnType<ProjectDataPort["purgeSessions"]>> = {
        deleted: [],
        kept: [],
        failed: [],
        failures: [],
      };
      // 逐个 workspace 串行：每组只交给持有这些会话运行态的那个进程，避免并发写同一个 CLI 库。
      for (const [workspacePath, group] of byWorkspace) {
        try {
          const purged = await options.agent.purge({
            workspace: { workspacePath },
            sessionIds: group.map((session) => session.sessionId),
            directories: [],
          });
          result.failures!.push(...purged.failed);
          result.deleted.push(...purged.deleted);
          result.kept.push(...purged.kept);
          result.failed.push(...purged.failed.flatMap((entry) => entry.sessionId ?? []));
        } catch (error) {
          // 整组未执行：行与文件都还在，按失败计入，重试时重新执行。
          log.warn(undefined, "会话数据清理失败", {
            sessions: group.length,
            error: String(error),
          });
          result.failed.push(...group.map((session) => session.sessionId));
          result.failures!.push(
            ...group.map((session) => ({ sessionId: session.sessionId, code: failureCode(error) })),
          );
        }
      }
      return result;
    },

    async purgeDirectories(directories) {
      let bytes = 0;
      const failed: string[] = [];
      const failures: NonNullable<
        Awaited<ReturnType<ProjectDataPort["purgeDirectories"]>>["failures"]
      > = [];
      // 每个cwd交给其真实已有Agent判运行态；不能让首个Agent替其它独立CLI裁决忙闲。
      for (const path of directories) {
        try {
          await options.withCheckpointLock(path, async () => {
            try {
              const purged = await options.agent.purge({
                workspace: { workspacePath: path },
                sessionIds: [],
                directories: [{ workspacePath: path }],
              });
              failures.push(...purged.failed);
              bytes += purged.memory.reduce((sum, entry) => sum + entry.bytes, 0);
              failed.push(...purged.failed.flatMap((entry) => entry.workspacePath ?? path));
            } catch (error) {
              log.warn(undefined, "目录记忆清理失败", { error: String(error) });
              failed.push(path);
              failures.push({ workspacePath: path, code: failureCode(error) });
            }
            // CLI仍持有记忆目录时不能继续清检查点；保留同目录全部数据供明确重试。
            if (failed.includes(path)) return;
            const directory = options.checkpointDirectory(path);
            try {
              const size = await directoryBytes(directory);
              await rm(directory, { recursive: true, force: true });
              bytes += size;
            } catch (error) {
              log.warn(undefined, "检查点清理失败", { error: String(error) });
              if (!failed.includes(path)) failed.push(path);
              failures.push({ workspacePath: path, code: "project.checkpoint-delete-failed" });
            }
          });
        } catch (error) {
          // 锁目录IO也属于该cwd的真实失败；保留结果并继续其它目录，不能丢失之前的部分成功。
          log.warn(undefined, "检查点资源锁失败", { error: String(error) });
          if (!failed.includes(path)) failed.push(path);
          failures.push({ workspacePath: path, code: "project.checkpoint-lock-failed" });
        }
      }
      return { bytes, failed, failures };
    },
  };
}
