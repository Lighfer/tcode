import type { SessionId } from "./shared.js";

/** 永久删除只保留身份与附件引用元数据，不备份会话正文。 */
export interface SessionDeletionReference {
  sessionId: SessionId;
  artifactId: string;
  referrers: Array<{ sessionId: SessionId; title: string }>;
}

export interface SessionDeletionSnapshot {
  ownerProjectPath?: string;
  workspacePath?: string;
  workspaceIdentity?: string;
  revision: string;
  sessionIds: SessionId[];
  forks: Array<{ sessionId: SessionId; title: string }>;
  references: SessionDeletionReference[];
  foreignRuntime: boolean;
  localRuntimeIds: SessionId[];
  pendingWork: boolean;
  deleting: boolean;
  completed: boolean;
}

/**
 * scanArtifactReferences=false：调用方已确认 owned tree 没有 artifact 文件，跳过引用扫描
 * （删除凭据仍有保留附件时照样扫描）。缺省为 true。预检、执行与写锁内复检必须传同一判定。
 */
export interface SessionDeletionInspectOptions {
  /** Project path proven at deletion admission; persisted in the purge receipt. */
  verifiedProjectPath?: string;
  scanArtifactReferences?: boolean;
}
