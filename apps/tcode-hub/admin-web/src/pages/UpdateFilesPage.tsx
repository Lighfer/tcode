import { Download, Search, Trash2 } from "lucide-react";
import { useState } from "react";
import { api } from "../api/endpoints.js";
import { useConfirm } from "../components/ConfirmDialog.js";
import { PageFrame } from "../components/PageFrame.js";
import { RefreshButton } from "../components/RefreshButton.js";
import { useToast } from "../components/Toast.js";
import { AsyncView, Notice, Pill } from "../components/ui.js";
import { useAction } from "../hooks/useAction.js";
import { useAsync } from "../hooks/useAsync.js";
import { formatBytes, formatDateTime } from "../lib/format.js";
import {
  updateFileKind,
  updateDirectoryChoices,
  UPDATE_FILE_KIND_LABELS,
} from "../lib/updateChoices.js";
import { UpdateUploadCard } from "./UpdateUploadCard.js";

export function UpdateFilesPage() {
  const toast = useToast();
  const state = useAsync(api.staticFiles);
  const overview = useAsync(api.overview);
  const { busy, run } = useAction();
  const { confirm, dialog } = useConfirm();
  const [filter, setFilter] = useState("");
  const [kind, setKind] = useState("all");
  const remove = (path: string) =>
    confirm({
      title: "删除更新文件",
      message:
        "将删除“" + path + "”。若已发布的版本索引仍引用它，客户端将无法下载安装包，请先核对引用。",
      confirmLabel: "删除文件",
      danger: true,
      onConfirm: async () => {
        if (await run(() => api.deleteStaticFile(path))) {
          toast.success("更新文件已删除");
          state.reload();
        }
      },
    });
  return (
    <PageFrame
      title="更新源"
      subtitle="维护客户端更新文件；先上传安装包与差分文件，最后上传版本索引。"
      actions={<RefreshButton loading={state.loading} onClick={state.reload} />}
    >
      <UpdateUploadCard
        maxUploadBytes={overview.data?.maxUploadBytes}
        directories={updateDirectoryChoices(state.data?.files ?? [])}
        onUploaded={state.reload}
      />
      <AsyncView state={state}>
        {({ files, truncated }) => {
          const keyword = filter.trim().toLowerCase();
          const visible = files.filter(
            (file) =>
              (!keyword || file.path.toLowerCase().includes(keyword)) &&
              (kind === "all" || updateFileKind(file.path) === kind),
          );
          return (
            <section className="content-section">
              <div className="list-toolbar">
                <h2>
                  已上传文件 <span className="muted">({files.length})</span>
                </h2>
                <label className="search-box">
                  <Search size={16} />
                  <input
                    type="search"
                    className="input"
                    aria-label="搜索更新文件"
                    placeholder="搜索文件名或目录"
                    value={filter}
                    onChange={(event) => setFilter(event.target.value)}
                  />
                </label>
                <select
                  className="input filter-select"
                  aria-label="更新文件用途筛选"
                  value={kind}
                  onChange={(event) => setKind(event.target.value)}
                >
                  <option value="all">全部文件用途</option>
                  {Object.entries(UPDATE_FILE_KIND_LABELS).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
              {truncated ? (
                <Notice tone="warning">文件列表达到显示上限，当前展示 {files.length} 项。</Notice>
              ) : null}
              {visible.length ? (
                <div className="resource-list">
                  {visible.map((file) => (
                    <article className="resource-card" key={file.path}>
                      <div className="resource-card__header">
                        <div>
                          <h3 className="mono">{file.path}</h3>
                          <div className="resource-card__meta">
                            <Pill
                              tone={
                                updateFileKind(file.path) === "metadata" ? "success" : undefined
                              }
                            >
                              {UPDATE_FILE_KIND_LABELS[updateFileKind(file.path)]}
                            </Pill>
                            <span>{formatBytes(file.size)}</span>
                            <span>{formatDateTime(file.modifiedAt, "zh-CN")}</span>
                          </div>
                        </div>
                        <div className="row row--wrap">
                          <a
                            className="btn btn--sm"
                            href={"/" + file.path.split("/").map(encodeURIComponent).join("/")}
                            download
                          >
                            <Download size={14} />
                            下载
                          </a>
                          {
                            <button
                              type="button"
                              className="btn btn--ghost btn--sm"
                              disabled={busy}
                              onClick={() => remove(file.path)}
                              aria-label={"删除 " + file.path}
                            >
                              <Trash2 size={14} />
                              删除
                            </button>
                          }
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              ) : (
                <div className="panel empty">
                  <h3>{files.length ? "没有匹配的更新文件" : "尚未上传更新文件"}</h3>
                  <p className="muted">
                    {files.length
                      ? "调整文件用途或搜索关键词。"
                      : "上传安装包、差分文件和对应版本索引后，客户端才能自动发现更新。"}
                  </p>
                </div>
              )}
            </section>
          );
        }}
      </AsyncView>
      {dialog}
    </PageFrame>
  );
}
