import { Button, Input, Progress } from "antd";
import { CloseOutlined } from "../../components/icons.js";
import { IdText } from "../../components/IdText.js";
import { StatusTag, type StatusTone } from "../../components/StatusTag.js";
import type { UploadRowState } from "../../hooks/useUploadQueue.js";
import { formatBytes } from "../../lib/format.js";
import type { QueueRow } from "../../lib/uploadBatch.js";
import { UPDATE_FILE_KIND_LABELS, type UpdateFileKind } from "../../lib/updateChoices.js";

const KIND_TONE: Readonly<Record<UpdateFileKind, StatusTone>> = {
  installer: "info",
  blockmap: "neutral",
  other: "neutral",
  metadata: "success",
};

const PENDING: UploadRowState = { status: "pending", progress: 0, error: null, sha512: null };

const STATUS_TEXT = { pending: "待上传", uploading: "上传中", done: "已上传", failed: "上传失败" };

interface UploadQueueListProps {
  rows: readonly QueueRow[];
  states: Readonly<Record<string, UploadRowState>>;
  /** 上传进行中：路径与移除都不可操作。 */
  locked: boolean;
  onPathChange: (id: string, path: string) => void;
  onRemove: (id: string) => void;
}

/** 上传队列：按实际上传顺序排列，每行可单独修改目标路径；已上传的行只读并显示 SHA-512。 */
export function UploadQueueList({
  rows,
  states,
  locked,
  onPathChange,
  onRemove,
}: UploadQueueListProps) {
  return (
    <ol className="upload-queue" aria-label="上传队列">
      {rows.map((row) => {
        const state = states[row.id] ?? PENDING;
        const done = state.status === "done";
        const problem = done ? null : (state.error ?? row.issue);
        const issueId = `upload-issue-${row.id}`;
        return (
          <li key={row.id} className={`upload-row upload-row--${state.status}`}>
            <div className="upload-row__head">
              <StatusTag tone={KIND_TONE[row.kind]}>{UPDATE_FILE_KIND_LABELS[row.kind]}</StatusTag>
              <span className="upload-row__name wrap-anywhere">{row.name}</span>
              <span className="muted numeric">{formatBytes(row.size)}</span>
              {row.overwrite && !done ? <StatusTag tone="warning">将覆盖</StatusTag> : null}
              <span className="upload-row__state">
                {state.status === "uploading"
                  ? `上传中 ${Math.round(state.progress * 100)}%`
                  : STATUS_TEXT[state.status]}
              </span>
              {!done && !locked ? (
                <Button
                  type="text"
                  size="small"
                  icon={<CloseOutlined />}
                  aria-label={`移除 ${row.name}`}
                  onClick={() => onRemove(row.id)}
                />
              ) : null}
            </div>
            {done ? (
              <div className="upload-row__result">
                <span className="mono wrap-anywhere">{row.path}</span>
                {state.sha512 ? (
                  <span className="upload-row__hash">
                    SHA-512{" "}
                    <IdText value={state.sha512} label={`${row.name} 的 SHA-512`} maxLength={24} />
                  </span>
                ) : null}
              </div>
            ) : (
              <Input
                className="mono"
                size="small"
                value={row.path}
                disabled={locked}
                placeholder="目标路径"
                aria-label={`${row.name} 的目标路径`}
                aria-invalid={problem ? true : undefined}
                aria-describedby={problem ? issueId : undefined}
                onChange={(event) => onPathChange(row.id, event.target.value)}
              />
            )}
            {state.status === "uploading" ? (
              <Progress
                percent={Math.round(state.progress * 100)}
                size="small"
                showInfo={false}
                aria-label={`${row.name} 的上传进度`}
              />
            ) : null}
            {problem ? (
              <p id={issueId} className="upload-row__issue">
                {problem}
              </p>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}
