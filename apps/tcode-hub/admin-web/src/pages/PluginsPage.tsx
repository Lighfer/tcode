import { Blocks, Search, Trash2, Upload } from "lucide-react";
import { useState, type FormEvent } from "react";
import { api } from "../api/endpoints.js";
import { useConfirm } from "../components/ConfirmDialog.js";
import { PageFrame } from "../components/PageFrame.js";
import { RefreshButton } from "../components/RefreshButton.js";
import { useToast } from "../components/Toast.js";
import { AsyncView, Field, FilePicker, Pill, ProgressBar } from "../components/ui.js";
import { useAction } from "../hooks/useAction.js";
import { useAsync } from "../hooks/useAsync.js";
import { useUpload } from "../hooks/useUpload.js";
import { formatBytes, formatDateTime, shortHash } from "../lib/format.js";
import { PluginMirrorCard } from "./PluginMirrorCard.js";

function PublishCard({
  maxUploadBytes,
  categories,
  onPublished,
}: {
  maxUploadBytes?: number;
  categories: readonly string[];
  onPublished: () => void;
}) {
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
      toast.success("已发布 " + result.plugin.name + " · " + result.plugin.version);
      setFile(null);
      setArchivePath("");
      setCategory("");
      onPublished();
    }
  };
  return (
    <form className="setting-card" onSubmit={submit}>
      <div className="setting-card__header">
        <span className="purpose-card__icon">
          <Upload size={22} />
        </span>
        <div>
          <h2>上传本地插件</h2>
          <p>选择插件 ZIP 包，Hub 自动读取清单中的名称和版本，校验后提供给客户端。</p>
        </div>
      </div>
      <FilePicker
        file={file}
        accept=".zip,application/zip"
        disabled={upload.busy}
        onChange={setFile}
      />
      <Field label="分类" hint="用于客户端市场展示；可沿用已有分类。">
        {(id) => (
          <select
            id={id}
            className="input"
            value={category}
            disabled={upload.busy}
            onChange={(event) => setCategory(event.target.value)}
          >
            <option value="">使用插件清单中的分类</option>
            {categories.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        )}
      </Field>
      <details className="legacy-details">
        <summary>高级包结构</summary>
        <Field
          label="压缩包内插件目录"
          hint="普通插件包留空自动识别。仅当一个 ZIP 内含多个插件时，填写清单所在的目录。"
        >
          {(id) => (
            <input
              id={id}
              className="input mono"
              value={archivePath}
              disabled={upload.busy}
              onChange={(event) => setArchivePath(event.target.value)}
              placeholder="例如 repo/plugins/my-plugin"
            />
          )}
        </Field>
      </details>
      {upload.busy ? <ProgressBar fraction={upload.progress} /> : null}
      <div className="setting-card__actions">
        <span className="field__hint">
          {maxUploadBytes ? "单个文件上限 " + formatBytes(maxUploadBytes) : "上传上限由 Hub 校验"}
        </span>
        <button type="submit" className="btn btn--primary" disabled={!file || upload.busy}>
          <Upload size={16} />
          {upload.busy ? "上传中 " + Math.round(upload.progress * 100) + "%" : "发布插件"}
        </button>
      </div>
    </form>
  );
}
export function PluginsPage() {
  const toast = useToast();
  const state = useAsync(api.plugins);
  const overview = useAsync(api.overview);
  const mirror = useAsync(api.pluginMirror);
  // 顶部刷新代表页面全部事实，不能只更新本地包而留下过期的镜像缓存标记。
  const reload = () => {
    state.reload();
    overview.reload();
    mirror.reload();
  };
  const { busy, run } = useAction();
  const { confirm, dialog } = useConfirm();
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const categories = [
    ...new Set([
      "文档",
      "开发工具",
      "浏览器",
      "效率工具",
      ...(state.data?.plugins.flatMap((plugin) => (plugin.category ? [plugin.category] : [])) ??
        []),
    ]),
  ];
  const remove = (name: string) =>
    confirm({
      title: "下架本地插件",
      message: "“" + name + "”将不再出现在客户端市场；客户端已经安装的副本仍可使用。",
      confirmLabel: "下架插件",
      danger: true,
      onConfirm: async () => {
        if (await run(() => api.removePlugin(name))) {
          toast.success("插件已下架");
          state.reload();
        }
      },
    });
  return (
    <PageFrame
      title="插件市场"
      subtitle="管理 Hub 提供的本地插件和官方镜像，客户端从 Hub 获取目录与安装包。"
      actions={
        <RefreshButton
          loading={state.loading || overview.loading || mirror.loading}
          onClick={reload}
        />
      }
    >
      <div className="grid grid--2">
        <PublishCard
          maxUploadBytes={overview.data?.maxUploadBytes}
          categories={categories}
          onPublished={state.reload}
        />
        <section className="setting-card">
          <div className="setting-card__header">
            <span className="purpose-card__icon">
              <Blocks size={22} />
            </span>
            <div>
              <h2>离线插件分发</h2>
              <p>Hub 提供统一安装来源；插件实际能力以包内说明和运行依赖为准。</p>
            </div>
          </div>
          <ul className="status-list">
            <li>
              <span>本地发布包</span>
              <strong>{state.data?.plugins.length ?? "—"} 个</strong>
            </li>
            <li>
              <span>名称与版本</span>
              <span>自动从清单读取</span>
            </li>
            <li>
              <span>同名插件</span>
              <span>本地包优先</span>
            </li>
          </ul>
          <p className="field__hint">
            浏览器、文档和技能等功能仍使用各自的运行环境；有模型或 MCP 依赖的插件需要相应配置。
          </p>
        </section>
      </div>
      <PluginMirrorCard state={mirror} />
      <AsyncView state={state}>
        {({ plugins }) => {
          const keyword = search.trim().toLowerCase();
          const visible = plugins.filter(
            (plugin) =>
              (!category || plugin.category === category) &&
              (!keyword || plugin.name.toLowerCase().includes(keyword)),
          );
          return (
            <section className="content-section">
              <div className="list-toolbar">
                <h2>
                  本地发布 <span className="muted">({plugins.length})</span>
                </h2>
                <label className="search-box">
                  <Search size={16} />
                  <input
                    className="input"
                    type="search"
                    aria-label="搜索本地插件"
                    placeholder="搜索插件名称"
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                  />
                </label>
                <select
                  className="input filter-select"
                  aria-label="本地插件分类"
                  value={category}
                  onChange={(event) => setCategory(event.target.value)}
                >
                  <option value="">全部分类</option>
                  {categories.map((value) => (
                    <option key={value} value={value}>
                      {value}
                    </option>
                  ))}
                </select>
              </div>
              {visible.length ? (
                <div className="resource-list">
                  {visible.map((plugin) => (
                    <article className="resource-card" key={plugin.name}>
                      <div className="resource-card__header">
                        <div>
                          <h3 className="mono">{plugin.name}</h3>
                          <div className="resource-card__meta">
                            <span>版本 {plugin.version}</span>
                            {plugin.category ? <Pill>{plugin.category}</Pill> : null}
                            <span>{formatBytes(plugin.size)}</span>
                          </div>
                        </div>
                        <button
                          type="button"
                          className="btn btn--ghost btn--sm"
                          disabled={busy}
                          onClick={() => remove(plugin.name)}
                          aria-label={"下架 " + plugin.name}
                        >
                          <Trash2 size={14} />
                          下架
                        </button>
                      </div>
                      <p className="card-meta">
                        更新于 {formatDateTime(plugin.updatedAt, "zh-CN")}
                      </p>
                      <details className="legacy-details card-meta">
                        <summary>校验与包信息</summary>
                        <dl className="kv">
                          <dt>SHA-256</dt>
                          <dd className="mono" title={plugin.sha256}>
                            {shortHash(plugin.sha256)}
                            <br />
                            {plugin.sha256}
                          </dd>
                          <dt>插件目录</dt>
                          <dd className="mono">{plugin.archivePath ?? "自动识别"}</dd>
                        </dl>
                      </details>
                    </article>
                  ))}
                </div>
              ) : (
                <div className="panel empty">
                  <h3>{plugins.length ? "没有匹配的本地插件" : "尚未发布本地插件"}</h3>
                  <p className="muted">
                    {plugins.length
                      ? "调整分类或搜索关键词。"
                      : "选择插件 ZIP 包并发布，客户端即可从 Hub 安装。"}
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
