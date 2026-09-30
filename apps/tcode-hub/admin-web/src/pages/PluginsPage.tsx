import { Trash2, Upload } from "lucide-react";
import { useState } from "react";
import type { FormEvent } from "react";
import { api } from "../api/endpoints.js";
import { useConfirm } from "../components/ConfirmDialog.js";
import { PageFrame } from "../components/PageFrame.js";
import { RefreshButton } from "../components/RefreshButton.js";
import { useToast } from "../components/Toast.js";
import { AsyncView, Field, FilePicker, Pill, ProgressBar } from "../components/ui.js";
import { useAction } from "../hooks/useAction.js";
import { useAsync } from "../hooks/useAsync.js";
import { useUpload } from "../hooks/useUpload.js";
import { useI18n } from "../i18n/index.js";
import { formatBytes, formatDateTime, shortHash } from "../lib/format.js";

function PublishCard({
  maxUploadBytes,
  onPublished,
}: {
  maxUploadBytes?: number;
  onPublished: () => void;
}) {
  const { t } = useI18n();
  const toast = useToast();
  const upload = useUpload(maxUploadBytes);
  const [file, setFile] = useState<File | null>(null);
  const [archivePath, setArchivePath] = useState("");
  const [category, setCategory] = useState("");

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!file) return;
    const result = await upload.start(file, (onProgress) =>
      api.publishPlugin(file, { archivePath, category }, onProgress),
    );
    if (result) {
      toast.success(
        t("plugins.published", { name: result.plugin.name, version: result.plugin.version }),
      );
      setFile(null);
      onPublished();
    }
  };

  return (
    <form className="card" onSubmit={submit}>
      <h2 className="card__title">{t("plugins.uploadTitle")}</h2>
      <p className="card__desc">{t("plugins.uploadDesc")}</p>
      <div className="card__body">
        <FilePicker
          file={file}
          accept=".zip,application/zip"
          disabled={upload.busy}
          onChange={setFile}
        />
        <div className="row">
          <Field label={t("plugins.archivePath")} hint={t("plugins.archivePathHint")}>
            {(id) => (
              <input
                id={id}
                className="input mono"
                value={archivePath}
                disabled={upload.busy}
                onChange={(event) => setArchivePath(event.target.value)}
              />
            )}
          </Field>
          <Field label={t("common.category")} hint={t("plugins.categoryHint")}>
            {(id) => (
              <input
                id={id}
                className="input"
                value={category}
                disabled={upload.busy}
                onChange={(event) => setCategory(event.target.value)}
              />
            )}
          </Field>
        </div>
        {upload.busy ? <ProgressBar fraction={upload.progress} /> : null}
        <div>
          <button type="submit" className="btn btn--primary" disabled={!file || upload.busy}>
            <Upload size={14} />
            {upload.busy
              ? t("common.uploading", { percent: Math.round(upload.progress * 100) })
              : t("plugins.publish")}
          </button>
        </div>
      </div>
    </form>
  );
}

export function PluginsPage() {
  const { t, dateLocale } = useI18n();
  const toast = useToast();
  const state = useAsync(api.plugins);
  const overview = useAsync(api.overview);
  const { run } = useAction();
  const { confirm, dialog } = useConfirm();

  const remove = (name: string) =>
    confirm({
      title: t("plugins.removeTitle"),
      message: t("plugins.removeMessage", { name }),
      confirmLabel: t("common.delete"),
      danger: true,
      onConfirm: async () => {
        if (await run(() => api.removePlugin(name))) {
          toast.success(t("plugins.removed", { name }));
          state.reload();
        }
      },
    });

  return (
    <PageFrame
      title={t("plugins.title")}
      subtitle={t("plugins.subtitle")}
      actions={<RefreshButton loading={state.loading} onClick={state.reload} />}
    >
      <PublishCard maxUploadBytes={overview.data?.maxUploadBytes} onPublished={state.reload} />
      <AsyncView state={state}>
        {({ plugins }) => (
          <div className="panel panel--grow">
            <div className="panel__scroll">
              {plugins.length === 0 ? (
                <div className="empty">{t("plugins.empty")}</div>
              ) : (
                <table className="table">
                  <thead>
                    <tr>
                      <th>{t("common.name")}</th>
                      <th>{t("common.version")}</th>
                      <th>{t("common.category")}</th>
                      <th>{t("common.size")}</th>
                      <th>sha256</th>
                      <th>{t("common.updatedAt")}</th>
                      <th className="cell-actions">{t("common.actions")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {plugins.map((plugin) => (
                      <tr key={plugin.name}>
                        <td className="mono">{plugin.name}</td>
                        <td>{plugin.version}</td>
                        <td>{plugin.category ? <Pill>{plugin.category}</Pill> : "-"}</td>
                        <td>{formatBytes(plugin.size)}</td>
                        <td className="mono" title={plugin.sha256}>
                          {shortHash(plugin.sha256)}
                        </td>
                        <td>{formatDateTime(plugin.updatedAt, dateLocale)}</td>
                        <td className="cell-actions">
                          <button
                            type="button"
                            className="btn btn--ghost btn--sm btn--icon"
                            aria-label={t("common.delete")}
                            title={t("common.delete")}
                            onClick={() => remove(plugin.name)}
                          >
                            <Trash2 size={14} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}
      </AsyncView>
      {dialog}
    </PageFrame>
  );
}
