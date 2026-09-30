import { Upload } from "lucide-react";
import { useState } from "react";
import type { FormEvent } from "react";
import { api } from "../api/endpoints.js";
import type { UploadedStaticFile } from "../api/types.js";
import { useToast } from "../components/Toast.js";
import { Field, FilePicker, Notice, ProgressBar } from "../components/ui.js";
import { useUpload } from "../hooks/useUpload.js";
import { useI18n } from "../i18n/index.js";
import type { MessageKey } from "../i18n/zh.js";
import { formatBytes } from "../lib/format.js";
import { checkUpdatePath } from "../lib/updatePath.js";

interface UpdateUploadCardProps {
  maxUploadBytes?: number;
  onUploaded: () => void;
}

/** 上传到更新源：目标路径默认取文件名，路径规则在前端即时预检，最终以 Hub 的校验为准。 */
export function UpdateUploadCard({ maxUploadBytes, onUploaded }: UpdateUploadCardProps) {
  const { t } = useI18n();
  const toast = useToast();
  const upload = useUpload(maxUploadBytes);
  const [file, setFile] = useState<File | null>(null);
  const [path, setPath] = useState("");
  const [pathEdited, setPathEdited] = useState(false);
  const [uploaded, setUploaded] = useState<UploadedStaticFile | null>(null);

  const issue = path === "" ? null : checkUpdatePath(path);

  const pickFile = (picked: File | null) => {
    setFile(picked);
    if (picked && !pathEdited) setPath(picked.name);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!file || checkUpdatePath(path) !== null) return;
    const result = await upload.start(file, (onProgress) =>
      api.uploadStaticFile(path, file, onProgress),
    );
    if (!result) return;
    toast.success(t("updates.uploaded", { path: result.path, size: formatBytes(result.size) }));
    setUploaded(result);
    setFile(null);
    setPath("");
    setPathEdited(false);
    onUploaded();
  };

  return (
    <form className="card" onSubmit={submit}>
      <h2 className="card__title">{t("updates.uploadTitle")}</h2>
      <p className="card__desc">{t("updates.uploadDesc")}</p>
      <div className="card__body">
        <FilePicker file={file} disabled={upload.busy} onChange={pickFile} />
        <Field label={t("updates.targetPath")} hint={t("updates.targetPathHint")}>
          {(id) => (
            <input
              id={id}
              className="input mono"
              value={path}
              aria-invalid={issue !== null}
              disabled={upload.busy}
              onChange={(event) => {
                setPath(event.target.value);
                setPathEdited(true);
              }}
            />
          )}
        </Field>
        {issue ? (
          <Notice tone="danger">{t(`updates.issue.${issue}` satisfies MessageKey)}</Notice>
        ) : null}
        {upload.busy ? <ProgressBar fraction={upload.progress} /> : null}
        <div>
          <button
            type="submit"
            className="btn btn--primary"
            disabled={!file || path === "" || issue !== null || upload.busy}
          >
            <Upload size={14} />
            {upload.busy
              ? t("common.uploading", { percent: Math.round(upload.progress * 100) })
              : t("updates.upload")}
          </button>
        </div>
        {uploaded ? (
          <dl className="kv">
            <dt>{t("updates.path")}</dt>
            <dd className="mono">{uploaded.path}</dd>
            <dt>{t("updates.sha512")}</dt>
            <dd className="mono">{uploaded.sha512}</dd>
          </dl>
        ) : null}
      </div>
    </form>
  );
}
