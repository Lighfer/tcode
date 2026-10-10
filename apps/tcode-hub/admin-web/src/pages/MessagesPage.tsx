import { useEffect, useState } from "react";
import { api } from "../api/endpoints.js";
import { PageFrame } from "../components/PageFrame.js";
import { RefreshButton } from "../components/RefreshButton.js";
import { AsyncView, Pill } from "../components/ui.js";
import { useAsync } from "../hooks/useAsync.js";
import { formatDateTime } from "../lib/format.js";
import { MessageComposer } from "./MessageComposer.js";

async function loadMessagesPage() {
  const [terminals, messages] = await Promise.all([api.terminals(), api.messages()]);
  return { ...terminals, ...messages };
}
export function MessagesPage({
  initialSelectedIds,
  onSelectionConsumed,
}: {
  initialSelectedIds: readonly string[];
  onSelectionConsumed: () => void;
}) {
  const state = useAsync(loadMessagesPage);
  const [status, setStatus] = useState("all");
  useEffect(() => {
    const timer = setInterval(state.reload, 10000);
    return () => clearInterval(timer);
  }, [state.reload]);
  return (
    <PageFrame
      title="消息推送"
      subtitle="向指定终端或所有已登记终端发送纯文本通知，查看实际接收进度。"
      actions={<RefreshButton loading={state.loading} onClick={state.reload} />}
    >
      <AsyncView state={state}>
        {({ terminals, messages }) => {
          const visible = messages.filter(
            (message) =>
              status === "all" || message.expiresAt > Date.now() === (status === "active"),
          );
          return (
            <>
              <MessageComposer
                terminals={terminals}
                initialSelectedIds={initialSelectedIds}
                onSelectionConsumed={onSelectionConsumed}
                onSent={state.reload}
              />
              <section className="content-section">
                <div className="list-toolbar">
                  <h2>
                    发送记录 <span className="muted">({messages.length})</span>
                  </h2>
                  <div className="content-tabs">
                    {(
                      [
                        ["all", "全部"],
                        ["active", "有效期内"],
                        ["expired", "已过期"],
                      ] as const
                    ).map(([value, label]) => (
                      <button
                        key={value}
                        type="button"
                        className="btn btn--sm"
                        aria-pressed={status === value}
                        onClick={() => setStatus(value)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
                <p className="field__hint">
                  终端先保存消息再确认接收；离线终端在有效期内重连补收。页面每 10 秒刷新接收数量。
                </p>
                {visible.length ? (
                  <div className="resource-list">
                    {visible.map((message) => (
                      <article key={message.id} className="resource-card message-record">
                        <div className="resource-card__header">
                          <div>
                            <h3>{message.title}</h3>
                            <div className="resource-card__meta">
                              <span>
                                {message.target.kind === "all"
                                  ? "发送时的所有已登记终端"
                                  : "指定终端"}
                              </span>
                              <span>
                                已接收 {message.acknowledgedCount} / {message.recipientCount}
                              </span>
                            </div>
                          </div>
                          <Pill tone={message.expiresAt > Date.now() ? "success" : undefined}>
                            {message.expiresAt > Date.now() ? "有效期内" : "已过期"}
                          </Pill>
                        </div>
                        <div
                          className="message-progress"
                          role="progressbar"
                          aria-label="终端接收进度"
                          aria-valuemin={0}
                          aria-valuemax={message.recipientCount}
                          aria-valuenow={message.acknowledgedCount}
                        >
                          <span
                            style={{
                              width:
                                (message.recipientCount
                                  ? (message.acknowledgedCount / message.recipientCount) * 100
                                  : 0) + "%",
                            }}
                          />
                        </div>
                        <p className="card-meta">
                          发送于 {formatDateTime(message.createdAt, "zh-CN")} · 到期{" "}
                          {formatDateTime(message.expiresAt, "zh-CN")}
                        </p>
                        <details className="legacy-details">
                          <summary>查看消息正文</summary>
                          <p className="message-text">{message.body}</p>
                          {message.target.kind === "clients" ? (
                            <p className="card-meta mono">
                              收件人：{message.target.clientIds.join("、")}
                            </p>
                          ) : null}
                        </details>
                      </article>
                    ))}
                  </div>
                ) : (
                  <div className="panel empty">
                    <h3>{messages.length ? "当前筛选下没有记录" : "尚未发送消息"}</h3>
                    <p className="muted">发送成功后可在这里查看接收进度与有效期。</p>
                  </div>
                )}
              </section>
            </>
          );
        }}
      </AsyncView>
    </PageFrame>
  );
}
