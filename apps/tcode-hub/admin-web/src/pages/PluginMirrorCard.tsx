import { CloudDownload, RefreshCw, Search } from "lucide-react";
import { useState } from "react";
import { api } from "../api/endpoints.js";
import { AsyncView, Pill } from "../components/ui.js";
import { useToast } from "../components/Toast.js";
import { useAction } from "../hooks/useAction.js";
import type { AsyncState } from "../hooks/useAsync.js";
import type { OfficialMirrorStatus } from "../api/types.js";
import { formatDateTime } from "../lib/format.js";

export function PluginMirrorCard({ state }: { state: AsyncState<OfficialMirrorStatus> }) {
  const { busy, run } = useAction();
  const toast = useToast();
  const [search, setSearch] = useState("");
  const [visibility, setVisibility] = useState("all");
  const update = async (task: () => Promise<unknown>, refreshed = false) => {
    if (await run(task)) {
      toast.success(refreshed ? "官方镜像已刷新" : "镜像设置已保存");
      state.reload();
    }
  };
  return (
    <section className="setting-card">
      <AsyncView state={state}>
        {(mirror) => {
          const keyword = search.trim().toLowerCase();
          const visible = mirror.plugins.filter(
            (plugin) =>
              (!keyword || plugin.name.toLowerCase().includes(keyword)) &&
              (visibility === "all" || plugin.hidden === (visibility === "hidden")),
          );
          return (
            <>
              <div className="setting-card__header">
                <span className="purpose-card__icon">
                  <CloudDownload size={22} />
                </span>
                <div>
                  <h2>官方插件镜像</h2>
                  <p>开启后由 Hub 访问官方来源，客户端继续只连接 Hub。默认关闭。</p>
                </div>
                <Pill tone={mirror.enabled ? "success" : undefined}>
                  {mirror.enabled ? "已开启" : "已关闭"}
                </Pill>
              </div>
              <label className="setting-toggle">
                <input
                  type="checkbox"
                  role="switch"
                  checked={mirror.enabled}
                  disabled={busy || state.loading}
                  onChange={(event) => {
                    const enabled = event.target.checked;
                    void update(() => api.setPluginMirror(enabled));
                  }}
                />
                <span>
                  <strong>允许 Hub 获取官方插件</strong>
                  <small>
                    开启后可手动刷新目录，安装时按需下载并缓存已校验的包；关闭后停止上游请求，已有缓存仍可使用。
                  </small>
                </span>
              </label>
              <div className="selection-bar">
                <span>
                  最近刷新：
                  {mirror.refreshedAt === null
                    ? "尚未刷新"
                    : formatDateTime(mirror.refreshedAt, "zh-CN")}{" "}
                  · {mirror.plugins.length} 个插件
                </span>
                <button
                  type="button"
                  className="btn"
                  disabled={!mirror.enabled || busy || state.loading}
                  onClick={() => void update(api.refreshPluginMirror, true)}
                >
                  <RefreshCw size={14} />
                  {busy ? "处理中…" : "刷新官方目录"}
                </button>
              </div>
              <p className="field__hint">
                同名本地发布包优先。隐藏仅调整客户端市场展示，不删除客户端已安装副本。
              </p>
              {mirror.plugins.length ? (
                <>
                  <div className="list-toolbar">
                    <label className="search-box">
                      <Search size={16} />
                      <input
                        type="search"
                        className="input"
                        aria-label="搜索官方插件"
                        placeholder="搜索插件名称"
                        value={search}
                        onChange={(event) => setSearch(event.target.value)}
                      />
                    </label>
                    <select
                      className="input filter-select"
                      aria-label="官方插件显示状态"
                      value={visibility}
                      onChange={(event) => setVisibility(event.target.value)}
                    >
                      <option value="all">全部显示状态</option>
                      <option value="visible">市场可见</option>
                      <option value="hidden">已隐藏</option>
                    </select>
                  </div>
                  {visible.length ? (
                    <div className="mirror-plugin-list">
                      {visible.map((plugin) => (
                        <article className="mirror-plugin" key={plugin.name}>
                          <div className="mirror-plugin__info">
                            <strong className="mono">{plugin.name}</strong>
                            <span>版本 {plugin.version}</span>
                            <Pill tone={plugin.cached ? "success" : undefined}>
                              {plugin.cached ? "已缓存" : "安装时下载"}
                            </Pill>
                            {plugin.hidden ? <Pill>已隐藏</Pill> : null}
                          </div>
                          <button
                            type="button"
                            className="btn btn--sm"
                            disabled={busy || state.loading}
                            onClick={() =>
                              void update(() =>
                                api.setMirroredPluginHidden(plugin.name, !plugin.hidden),
                              )
                            }
                          >
                            {plugin.hidden ? "显示在市场" : "隐藏"}
                          </button>
                        </article>
                      ))}
                    </div>
                  ) : (
                    <p className="muted">没有匹配的官方插件。</p>
                  )}
                </>
              ) : (
                <p className="muted">尚无镜像目录。开启后点击“刷新官方目录”获取可用插件。</p>
              )}
            </>
          );
        }}
      </AsyncView>
    </section>
  );
}
