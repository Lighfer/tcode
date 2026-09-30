import { Trash2 } from "lucide-react";
import { useState } from "react";
import { api } from "../api/endpoints.js";
import { useConfirm } from "../components/ConfirmDialog.js";
import { PageFrame } from "../components/PageFrame.js";
import { RefreshButton } from "../components/RefreshButton.js";
import { useToast } from "../components/Toast.js";
import { AsyncView, Notice, Pill } from "../components/ui.js";
import { useAction } from "../hooks/useAction.js";
import { useAsync } from "../hooks/useAsync.js";
import { useI18n } from "../i18n/index.js";
import { formatBytes, formatDateTime } from "../lib/format.js";
import { isUpdateMetadataPath } from "../lib/updatePath.js";
import { UpdateUploadCard } from "./UpdateUploadCard.js";

export function UpdateFilesPage() {
  const { t, dateLocale } = useI18n();
  const toast = useToast();
  const state = useAsync(api.staticFiles);
  const overview = useAsync(api.overview);
  const { run } = useAction();
  const { confirm, dialog } = useConfirm();
  const [filter, setFilter] = useState("");

  const remove = (path: string) =>
    confirm({
      title: t("updates.deleteTitle"),
      message: t("updates.deleteMessage", { path }),
      confirmLabel: t("common.delete"),
      danger: true,
      onConfirm: async () => {
        if (await run(() => api.deleteStaticFile(path))) {
          toast.success(t("updates.deleted", { path }));
          state.reload();
        }
      },
    });

  return (
    <PageFrame
      title={t("updates.title")}
      subtitle={t("updates.subtitle")}
      actions={<RefreshButton loading={state.loading} onClick={state.reload} />}
    >
      <UpdateUploadCard maxUploadBytes={overview.data?.maxUploadBytes} onUploaded={state.reload} />
      <AsyncView state={state}>
        {({ files, truncated }) => {
          const keyword = filter.trim().toLowerCase();
          const visible = keyword
            ? files.filter((file) => file.path.toLowerCase().includes(keyword))
            : files;
          return (
            <div className="panel panel--grow">
              <div className="panel__head">
                <input
                  className="input"
                  placeholder={t("updates.filter")}
                  aria-label={t("updates.filter")}
                  value={filter}
                  onChange={(event) => setFilter(event.target.value)}
                />
              </div>
              {truncated ? (
                <Notice tone="warning">{t("updates.truncated", { count: files.length })}</Notice>
              ) : null}
              <div className="panel__scroll">
                {visible.length === 0 ? (
                  <div className="empty">{t("updates.empty")}</div>
                ) : (
                  <table className="table">
                    <thead>
                      <tr>
                        <th>{t("updates.path")}</th>
                        <th>{t("common.size")}</th>
                        <th>{t("updates.modifiedAt")}</th>
                        <th className="cell-actions">{t("common.actions")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visible.map((file) => (
                        <tr key={file.path}>
                          <td className="cell-path mono truncate" title={file.path}>
                            {file.path}{" "}
                            {file.managedBy === "catalog" ? (
                              <Pill>{t("updates.managed")}</Pill>
                            ) : null}
                            {isUpdateMetadataPath(file.path) ? (
                              <Pill tone="success">{t("updates.metadata")}</Pill>
                            ) : null}
                          </td>
                          <td>{formatBytes(file.size)}</td>
                          <td>{formatDateTime(file.modifiedAt, dateLocale)}</td>
                          <td className="cell-actions">
                            {file.managedBy ? null : (
                              <button
                                type="button"
                                className="btn btn--ghost btn--sm btn--icon"
                                aria-label={t("common.delete")}
                                title={t("common.delete")}
                                onClick={() => remove(file.path)}
                              >
                                <Trash2 size={14} />
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          );
        }}
      </AsyncView>
      {dialog}
    </PageFrame>
  );
}
