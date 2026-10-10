import { Eraser, ExternalLink, Search, Trash2 } from "lucide-react";
import { useState } from "react";
import { api } from "../api/endpoints.js";
import type { ShareAccessMode } from "../api/types.js";
import { useConfirm } from "../components/ConfirmDialog.js";
import { PageFrame } from "../components/PageFrame.js";
import { RefreshButton } from "../components/RefreshButton.js";
import { useToast } from "../components/Toast.js";
import { AsyncView, Pill } from "../components/ui.js";
import { useAction } from "../hooks/useAction.js";
import { useAsync } from "../hooks/useAsync.js";
import { formatDateTime } from "../lib/format.js";

const MODES: Readonly<Record<ShareAccessMode, string>> = {
  private: "仅自己访问",
  public_readonly: "公开只读",
  public_importable: "公开可导入",
};
export function SharesPage() {
  const toast = useToast();
  const state = useAsync(api.shares);
  const { busy, run } = useAction();
  const { confirm, dialog } = useConfirm();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [mode, setMode] = useState("all");
  const purgeExpired = () =>
    confirm({
      title: "清理过期分享",
      message: "将删除过期分享及其附件，释放存储空间；未过期的分享保留。",
      confirmLabel: "清理过期分享",
      danger: true,
      onConfirm: async () => {
        const result = await run(api.purgeShares);
        if (result) {
          toast.success("已清理 " + result.purged + " 项过期分享");
          state.reload();
        }
      },
    });
  const revoke = (code: string, title: string) =>
    confirm({
      title: "撤销会话分享",
      message: "“" + title + "”的分享链接将失效，已导入到客户端的会话副本仍保留。",
      confirmLabel: "撤销分享",
      danger: true,
      onConfirm: async () => {
        if (await run(() => api.revokeShare(code))) {
          toast.success("分享已撤销");
          state.reload();
        }
      },
    });
  return (
    <PageFrame
      title="会话分享"
      subtitle="管理客户端发布的分享链接、访问方式与有效期；可撤销分享或清理过期附件。"
      actions={
        <>
          <RefreshButton loading={state.loading} onClick={state.reload} />
          <button type="button" className="btn" disabled={busy} onClick={purgeExpired}>
            <Eraser size={16} />
            清理过期分享
          </button>
        </>
      }
    >
      <div className="list-toolbar">
        <label className="search-box">
          <Search size={16} />
          <input
            type="search"
            className="input"
            aria-label="搜索会话分享"
            placeholder="搜索标题或分享码"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
        <div className="row row--wrap">
          <select
            className="input filter-select"
            aria-label="分享有效期筛选"
            value={status}
            onChange={(event) => setStatus(event.target.value)}
          >
            <option value="all">全部有效期</option>
            <option value="active">有效期内</option>
            <option value="expired">已过期</option>
          </select>
          <select
            className="input filter-select"
            aria-label="分享访问方式筛选"
            value={mode}
            onChange={(event) => setMode(event.target.value)}
          >
            <option value="all">全部访问方式</option>
            {Object.entries(MODES).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>
      </div>
      <AsyncView state={state}>
        {({ shares }) => {
          const keyword = search.trim().toLowerCase();
          const visible = shares.filter(
            (share) =>
              (mode === "all" || share.accessMode === mode) &&
              (status === "all" || share.expiresAt > Date.now() === (status === "active")) &&
              (!keyword ||
                [share.title, share.code].some((value) => value.toLowerCase().includes(keyword))),
          );
          return (
            <>
              <div className="section-heading">
                <h2>已发布分享</h2>
              </div>
              <div className="selection-bar">
                <span>
                  共 {shares.length} 项分享 · 当前显示 {visible.length} 项
                </span>
              </div>
              {visible.length ? (
                <div className="resource-list">
                  {visible.map((share) => (
                    <article key={share.code} className="resource-card">
                      <div className="resource-card__header">
                        <div>
                          <h3>{share.title}</h3>
                          <div className="resource-card__meta">
                            <Pill>{MODES[share.accessMode]}</Pill>
                            <span>{share.uploadedArtifacts} 个附件</span>
                            <Pill tone={share.expiresAt > Date.now() ? "success" : undefined}>
                              {share.expiresAt > Date.now() ? "有效期内" : "已过期"}
                            </Pill>
                          </div>
                        </div>
                        <div className="row row--wrap">
                          <a
                            className="btn btn--sm"
                            href={"/cn/share/" + encodeURIComponent(share.code)}
                            target="_blank"
                            rel="noreferrer"
                          >
                            <ExternalLink size={14} />
                            查看分享
                          </a>
                          <button
                            type="button"
                            className="btn btn--ghost btn--sm"
                            disabled={busy}
                            onClick={() => revoke(share.code, share.title)}
                            aria-label={"撤销 " + share.title}
                          >
                            <Trash2 size={14} />
                            撤销
                          </button>
                        </div>
                      </div>
                      <dl className="resource-details">
                        <div>
                          <dt>创建于</dt>
                          <dd>{formatDateTime(share.createdAt, "zh-CN")}</dd>
                        </div>
                        <div>
                          <dt>到期时间</dt>
                          <dd>{formatDateTime(share.expiresAt, "zh-CN")}</dd>
                        </div>
                      </dl>
                      <details className="legacy-details card-meta">
                        <summary>分享标识</summary>
                        <dl className="kv">
                          <dt>分享码</dt>
                          <dd className="mono">{share.code}</dd>
                          <dt>发布者标识前缀</dt>
                          <dd className="mono">{share.ownerPrefix}</dd>
                        </dl>
                        <p className="field__hint">仅展示发布者标识的前 8 位，用于区分来源。</p>
                      </details>
                    </article>
                  ))}
                </div>
              ) : (
                <div className="panel empty">
                  <h3>{shares.length ? "没有匹配的分享" : "尚无会话分享"}</h3>
                  <p className="muted">
                    {shares.length
                      ? "调整筛选条件或搜索关键词。"
                      : "在 TCode 中分享会话后，可在这里管理链接与附件。"}
                  </p>
                </div>
              )}
            </>
          );
        }}
      </AsyncView>
      {dialog}
    </PageFrame>
  );
}
