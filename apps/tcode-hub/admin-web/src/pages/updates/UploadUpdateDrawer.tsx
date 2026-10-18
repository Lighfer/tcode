import { Alert, App, Button, Input, Progress, Select } from "antd";
import { useCallback, useMemo, useRef, useState } from "react";
import { useConfirm } from "../../components/ConfirmProvider.js";
import { Field } from "../../components/Field.js";
import { FileDropzone } from "../../components/FileDropzone.js";
import { FormDrawer } from "../../components/FormDrawer.js";
import { useUploadQueue, type UploadJob } from "../../hooks/useUploadQueue.js";
import { formatBytes } from "../../lib/format.js";
import {
  buildQueueRows,
  orderQueue,
  type QueueEntry,
  type QueueRow,
} from "../../lib/uploadBatch.js";
import { UploadQueueList } from "./UploadQueueList.js";

/** 目录下拉里表示“新建目录”的选项值；包含 * 不可能是合法路径，不会与已有目录重名。 */
const CUSTOM_DIRECTORY = "*";

interface DraftEntry extends QueueEntry {
  readonly file: File;
}

interface UploadUpdateDrawerProps {
  maxUploadBytes: number | undefined;
  /** 已有目录；空字符串表示更新源根目录。 */
  directories: readonly string[];
  /** 更新源里已有的文件路径，用来标出会被覆盖的文件。 */
  existingPaths: ReadonlySet<string>;
  /** 一批上传结束（成功或中止）且至少传成功一个文件后调用，抽屉保持打开。 */
  onUploaded: () => void;
  onClose: () => void;
}

/**
 * 上传更新文件：一次选择或拖入一次发版的全部文件，队列按「安装包 → 差分文件 → 其他 → 版本索引」
 * 的顺序串行上传（索引最后，Hub 接收索引时会校验它引用的安装包已存在）。某个文件失败即停止，
 * 修正后可从失败处继续，已成功的文件不会重复上传。
 */
export function UploadUpdateDrawer({
  maxUploadBytes,
  directories,
  existingPaths,
  onUploaded,
  onClose,
}: UploadUpdateDrawerProps) {
  const { message } = App.useApp();
  const confirm = useConfirm();
  const [entries, setEntries] = useState<readonly DraftEntry[]>([]);
  const [directory, setDirectory] = useState("");
  const [customDirectory, setCustomDirectory] = useState("");
  // 已经在覆盖确认里同意过的路径；中途失败后继续上传时不再重复询问。
  const [acknowledged, setAcknowledged] = useState<ReadonlySet<string>>(new Set());
  const nextId = useRef(0);

  const settled = useCallback(
    (uploaded: number) => {
      if (uploaded === 0) return;
      message.success(`已上传 ${uploaded} 个文件`);
      onUploaded();
    },
    [message, onUploaded],
  );
  const queue = useUploadQueue(settled);

  const ordered = useMemo(() => orderQueue(entries), [entries]);
  const awaitingDirectory = directory === CUSTOM_DIRECTORY && customDirectory === "";
  const rows = useMemo(
    () =>
      buildQueueRows(ordered, {
        directory: directory === CUSTOM_DIRECTORY ? customDirectory : directory,
        awaitingDirectory,
        maxUploadBytes,
        existingPaths,
      }),
    [ordered, directory, customDirectory, awaitingDirectory, maxUploadBytes, existingPaths],
  );

  const statusOf = (row: QueueRow) => queue.states[row.id]?.status ?? "pending";
  const doneCount = rows.filter((row) => statusOf(row) === "done").length;
  const remaining = rows.filter((row) => statusOf(row) !== "done");
  const invalidCount = remaining.filter((row) => row.issue !== null).length;
  const hasFailure = remaining.some((row) => statusOf(row) === "failed");
  const allDone = rows.length > 0 && remaining.length === 0;
  const started = rows.some((row) => statusOf(row) !== "pending");
  const canStart = remaining.length > 0 && invalidCount === 0 && !queue.busy;
  const totalBytes = rows.reduce((sum, row) => sum + row.size, 0);
  // 已有文件传成功后目录固定，同一批文件不会散落到两个目录；上传进行中同样不可改，否则界面显示的路径会与已发出的请求不一致。
  // 控件上显式传入的 disabled 会覆盖表单整体的禁用状态，因此上传中的锁定必须写在这里。
  const directoryLocked = doneCount > 0 || queue.busy;

  const addFiles = (files: File[]) =>
    setEntries((current) => [
      ...current,
      ...files.map((file) => ({ id: `upload-${nextId.current++}`, file, customPath: null })),
    ]);
  const setPath = (id: string, customPath: string) =>
    setEntries((current) =>
      current.map((entry) => (entry.id === id ? { ...entry, customPath } : entry)),
    );
  const remove = (id: string) =>
    setEntries((current) => current.filter((entry) => entry.id !== id));
  const clear = () => {
    setEntries([]);
    queue.reset();
  };

  const begin = () => {
    if (!canStart) return;
    const jobs: UploadJob[] = [];
    ordered.forEach((entry, index) => {
      const row = rows[index];
      if (row && statusOf(row) !== "done")
        jobs.push({ id: row.id, path: row.path, file: entry.file });
    });
    const overwrites = remaining.filter((row) => row.overwrite && !acknowledged.has(row.path));
    if (overwrites.length === 0) {
      void queue.start(jobs);
      return;
    }
    confirm({
      title: "覆盖已有文件",
      content: (
        <>
          <p>更新源里已有以下 {overwrites.length} 个文件，上传会直接替换它们：</p>
          <ul className="tooltip-list mono">
            {overwrites.map((row) => (
              <li key={row.id}>{row.path}</li>
            ))}
          </ul>
        </>
      ),
      okText: "覆盖并上传",
      danger: true,
      // 确认框随即关闭，上传在抽屉里继续显示进度，不能等上传结束才关闭确认框。
      onConfirm: async () => {
        setAcknowledged((current) => new Set([...current, ...overwrites.map((row) => row.path)]));
        void queue.start(jobs);
      },
    });
  };

  return (
    <FormDrawer
      open
      title="上传更新文件"
      size={720}
      submitText={
        allDone ? "已全部上传" : `${hasFailure ? "继续上传" : "开始上传"}（${remaining.length}）`
      }
      cancelText={doneCount > 0 ? "完成" : "取消"}
      saving={queue.busy}
      submitDisabled={!canStart}
      onSubmit={begin}
      onClose={onClose}
    >
      <FileDropzone
        label="更新文件"
        disabled={queue.busy}
        onFiles={addFiles}
        hint={
          <>
            一次选择本次发版的安装包、对应的 .blockmap 与 latest / preview 版本索引。无论选择顺序，
            Hub 都按「安装包 → .blockmap → 版本索引」上传，版本索引最后发布，客户端才会发现新版本。
            {maxUploadBytes ? `单个文件上限 ${formatBytes(maxUploadBytes)}。` : ""}
          </>
        }
      >
        <Field
          label="目标目录"
          extra="作用于安装包、.blockmap 与其他文件；版本索引固定放在根目录（自动更新读取的位置）。"
        >
          {(id) => (
            <Select
              id={id}
              value={directory}
              disabled={directoryLocked}
              options={[
                ...directories.map((value) => ({
                  value,
                  label: value || "根目录（自动更新使用）",
                })),
                { value: CUSTOM_DIRECTORY, label: "新建自定义目录…" },
              ]}
              onChange={setDirectory}
            />
          )}
        </Field>
        {directory === CUSTOM_DIRECTORY ? (
          <Field label="新目录名称" required extra="使用英文、数字或连字符；多层目录用 / 分隔。">
            {(id) => (
              <Input
                id={id}
                className="mono"
                value={customDirectory}
                placeholder="例如 linux"
                disabled={directoryLocked}
                onChange={(event) => setCustomDirectory(event.target.value)}
              />
            )}
          </Field>
        ) : null}
        {rows.length === 0 ? (
          <p className="upload-empty">队列为空。选择文件后，会按实际上传顺序列在这里。</p>
        ) : (
          <section className="upload-section" aria-label="上传队列概览">
            <div className="upload-section__head">
              <h3 className="upload-section__title">
                上传队列 · {rows.length} 个文件 · {formatBytes(totalBytes)}
              </h3>
              <Button
                type="link"
                size="small"
                disabled={queue.busy || doneCount > 0}
                onClick={clear}
              >
                清空队列
              </Button>
            </div>
            {started ? (
              <Progress
                percent={Math.round((doneCount / rows.length) * 100)}
                format={() => `已完成 ${doneCount} / ${rows.length}`}
                aria-label="总体上传进度"
              />
            ) : null}
            <UploadQueueList
              rows={rows}
              states={queue.states}
              locked={queue.busy}
              onPathChange={setPath}
              onRemove={remove}
            />
            {invalidCount > 0 ? (
              <Alert
                type="warning"
                showIcon
                title={`有 ${invalidCount} 个文件需要先处理（见标红的说明），处理后才能上传。`}
              />
            ) : null}
            {allDone ? (
              <Alert
                type="success"
                showIcon
                title={`全部 ${rows.length} 个文件已上传`}
                action={
                  <Button size="small" onClick={clear}>
                    继续添加
                  </Button>
                }
              />
            ) : null}
          </section>
        )}
      </FileDropzone>
    </FormDrawer>
  );
}
