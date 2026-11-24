// 项目数据测量与永久清理共用同一命令入口，operation严格区分读写语义。
export type ProjectDataRequest =
  | { operation: "measure"; projectIds: string[]; hostId?: string }
  | { operation: "purge"; projectId: string; hostId?: string };
export type ProjectDataResult =
  | { operation: "measure"; projects: ProjectDataMeasure[] }
  | { operation: "purge"; result: ProjectDataDeleteResult };

/**
 * 彻底删除数据的一个会话：sessionId 即任务 ID；workspacePath 是会话的归属 workspace，
 * 决定由哪个 Agent 进程执行（docs/git/worktree.md §2.1）。worktree 任务的 cwd 与它不同。
 */
export interface ProjectDataSession {
  sessionId: string;
  workspacePath: string;
}

/** 清理失败的可重试原因，来源为CLI实际结果，不由UI推断运行态。 */
export interface ProjectDataFailure {
  sessionId?: string;
  workspacePath?: string;
  code: string;
}

/**
 * 项目数据删除的副作用端口（node.ts 装配：CLI 会话数据 + git checkpoint 目录）。
 * 大小只统计真正从磁盘删除的文件；数据库行删除不计入（库文件不收缩）。
 */
export interface ProjectDataPort {
  measure(input: { sessions: ProjectDataSession[]; directories: string[] }): Promise<{
    sessions: Array<{ sessionId: string; bytes: number }>;
    directories: Array<{ path: string; memoryBytes: number; checkpointBytes: number }>;
  }>;
  /** 运行中、或附件仍被别的会话引用的会话保留在 kept；文件删除失败的会话保留行并计入 failed。 */
  purgeSessions(sessions: ProjectDataSession[]): Promise<{
    deleted: Array<{ sessionId: string; bytes: number }>;
    kept: Array<{ sessionId: string; reason: "running" | "referenced" }>;
    failed: string[];
    failures?: ProjectDataFailure[];
  }>;
  /** 删除这些目录的记忆与文件检查点。 */
  purgeDirectories(
    directories: string[],
  ): Promise<{ bytes: number; failed: string[]; failures?: ProjectDataFailure[] }>;
}

export interface ProjectDataMeasure {
  id: string;
  sessions: number;
  sessionBytes: number;
  checkpointBytes: number;
  memoryBytes: number;
}

export interface ProjectDataDeleteResult {
  failures?: ProjectDataFailure[];
  freedBytes: number;
  deletedSessions: number;
  /** 仍在运行而保留的会话数；>0 时项目保持软删除，可恢复、可重试。 */
  runningSessions: number;
  /** 附件仍被别的会话（如别的项目里的 fork）引用而保留的会话数；同样保持软删除。 */
  referencedSessions: number;
  /** 删除失败的会话与目录数；>0 时同样保持软删除。 */
  failed: number;
}
