import { Upload } from "lucide-react";
import { useState, type FormEvent } from "react";
import { api } from "../api/endpoints.js";
import type { UploadedStaticFile } from "../api/types.js";
import { useToast } from "../components/Toast.js";
import { Field, FilePicker, Notice, ProgressBar } from "../components/ui.js";
import { useUpload } from "../hooks/useUpload.js";
import { useI18n } from "../i18n/index.js";
import type { MessageKey } from "../i18n/zh.js";
import { formatBytes } from "../lib/format.js";
import { checkUpdatePath } from "../lib/updatePath.js";
import { updateFileKind, updateUploadPath, UPDATE_FILE_KIND_LABELS } from "../lib/updateChoices.js";

export function UpdateUploadCard({
  maxUploadBytes,
  directories,
  onUploaded,
}: {
  maxUploadBytes?: number;
  directories: readonly string[];
  onUploaded: () => void;
}) {
  const { t } = useI18n();
  const toast = useToast();
  const upload = useUpload(maxUploadBytes);
  const [file, setFile] = useState<File | null>(null);
  const [directory, setDirectory] = useState("");
  const [customDirectory, setCustomDirectory] = useState("");
  const [customPath, setCustomPath] = useState<string | null>(null);
  const [uploaded, setUploaded] = useState<UploadedStaticFile | null>(null);
  const chosenDirectory = directory === "custom" ? customDirectory : directory;
  const path = customPath ?? (file ? updateUploadPath(chosenDirectory, file.name) : "");
  const issue = path ? checkUpdatePath(path) : null;
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!file || checkUpdatePath(path) !== null) return;
    const result = await upload.start(file, (onProgress) =>
      api.uploadStaticFile(path, file, onProgress),
    );
    if (!result) return;
    toast.success("已上传 " + result.path + " · " + formatBytes(result.size));
    setUploaded(result);
    setFile(null);
    setCustomPath(null);
    onUploaded();
  };
  return (
    <form className="setting-card" onSubmit={submit}>
      <div className="setting-card__header">
        <span className="purpose-card__icon">
          <Upload size={22} />
        </span>
        <div>
          <h2>上传更新文件</h2>
          <p>选择文件和目标目录，默认保留文件名。版本索引发布后，客户端才会发现新版本。</p>
        </div>
      </div>
      <div className="upload-steps">
        <span>
          <b>1</b>安装包
        </span>
        <span>
          <b>2</b>对应的 .blockmap
        </span>
        <span>
          <b>3</b>latest / preview 版本索引
        </span>
      </div>
      <FilePicker
        file={file}
        disabled={upload.busy}
        onChange={(picked) => {
          setFile(picked);
          setCustomPath(null);
        }}
      />
      <Field label="目标目录" hint="选择已有目录；自动更新索引应放在更新源根目录。">
        {(id) => (
          <select
            id={id}
            className="input"
            value={directory}
            disabled={upload.busy}
            onChange={(event) => {
              setDirectory(event.target.value);
              setCustomPath(null);
            }}
          >
            {directories.map((value) => (
              <option key={value} value={value}>
                {value || "根目录（自动更新使用）"}
              </option>
            ))}
            <option value="custom">新建自定义目录…</option>
          </select>
        )}
      </Field>
      {directory === "custom" ? (
        <Field label="新目录名称" hint="使用英文、数字或连字符；多层目录用 / 分隔。">
          {(id) => (
            <input
              id={id}
              className="input mono"
              disabled={upload.busy}
              value={customDirectory}
              onChange={(event) => setCustomDirectory(event.target.value)}
              placeholder="例如 linux"
              required
            />
          )}
        </Field>
      ) : null}
      {file ? (
        <div className="upload-target">
          <PillSummary path={path} />
          <p className="field__hint">
            文件大小：{formatBytes(file.size)} · 用途：
            {UPDATE_FILE_KIND_LABELS[updateFileKind(path)]}
          </p>
        </div>
      ) : null}
      <details className="legacy-details">
        <summary>自定义文件名或完整路径</summary>
        <Field label="完整目标路径" hint="通常无需修改。仅当文件名与更新索引引用不一致时使用。">
          {(id) => (
            <input
              id={id}
              className="input mono"
              value={path}
              disabled={upload.busy}
              onChange={(event) => setCustomPath(event.target.value)}
            />
          )}
        </Field>
      </details>
      {issue ? <Notice tone="danger">{t(("updates.issue." + issue) as MessageKey)}</Notice> : null}
      {upload.busy ? <ProgressBar fraction={upload.progress} /> : null}
      <div className="setting-card__actions">
        <span className="field__hint">
          {maxUploadBytes ? "单个文件上限 " + formatBytes(maxUploadBytes) : "文件上限由 Hub 校验"}
        </span>
        <button
          type="submit"
          className="btn btn--primary"
          disabled={!file || !path || issue !== null || upload.busy}
        >
          <Upload size={16} />
          {upload.busy ? "上传中 " + Math.round(upload.progress * 100) + "%" : "上传文件"}
        </button>
      </div>
      {uploaded ? (
        <details className="legacy-details">
          <summary>最近上传结果</summary>
          <dl className="kv">
            <dt>文件路径</dt>
            <dd className="mono">{uploaded.path}</dd>
            <dt>SHA-512</dt>
            <dd className="mono">{uploaded.sha512}</dd>
          </dl>
        </details>
      ) : null}
    </form>
  );
}
function PillSummary({ path }: { path: string }) {
  return <p className="mono">将上传到：{path}</p>;
}
