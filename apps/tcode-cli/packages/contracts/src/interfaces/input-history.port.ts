import type { InputHistoryId, ProjectId, SessionId } from "./shared.js";

export type InputHistoryKind = "prompt" | "steered_input" | "slash_command";

export interface InputHistoryAttachment {
  type: "file" | "image" | "pdf" | "url";
  path?: string;
  content?: string;
}

export interface InputHistoryEntry {
  id: InputHistoryId;
  projectID: ProjectId;
  sessionID?: SessionId;
  text: string;
  attachments?: InputHistoryAttachment[];
  kind: InputHistoryKind;
  time: {
    created: number;
  };
}

export interface RecordInputHistoryInput {
  projectID: ProjectId;
  sessionID?: SessionId;
  text: string;
  attachments?: InputHistoryAttachment[];
  kind: InputHistoryKind;
  time?: {
    created?: number;
  };
}

export interface RecallPreviousInputHistoryInput {
  projectID: ProjectId;
  skip?: number;
  /** 旧项目ID有损时，仅用完整绑定workspace证明关联会话历史归属；不认领无session旧行。 */
  workspace?: { workspacePath: string; workspaceIdentity?: string };
}

export interface InputHistoryStorePort {
  recordInputHistory(input: RecordInputHistoryInput): Promise<InputHistoryEntry | null>;
  recallPreviousInputHistory(
    input: RecallPreviousInputHistoryInput,
  ): Promise<InputHistoryEntry | null>;
}
