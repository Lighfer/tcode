import { Send, Monitor } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../api/endpoints.js";
import type { ModelVersion, TerminalEntry } from "../api/types.js";
import { PageFrame } from "../components/PageFrame.js";
import { RefreshButton } from "../components/RefreshButton.js";
import { AsyncView, Field, Pill } from "../components/ui.js";
import { useAsync } from "../hooks/useAsync.js";
import { TerminalIp, IpUserStatus, useIpUsers } from "../components/TerminalIp.js";
import { formatDateTime } from "../lib/format.js";
import {
  filterTerminals,
  selectVisibleTerminals,
  terminalOsLabel,
  TERMINAL_PLATFORMS,
  type TerminalFilters,
} from "../lib/terminalFilters.js";

function TerminalCard({
  terminal,
  current,
  selected,
  onSelect,
}: {
  terminal: TerminalEntry;
  current: ModelVersion;
  selected: boolean;
  onSelect: (checked: boolean) => void;
}) {
  const synchronized =
    terminal.modelVersion?.instanceId === current.instanceId &&
    terminal.modelVersion.revision === current.revision;
  return (
    <article className="resource-card terminal-card">
      <div className="resource-card__header">
        <label className="terminal-select">
          <input
            type="checkbox"
            aria-label={"选择终端 " + terminal.id}
            checked={selected}
            onChange={(event) => onSelect(event.target.checked)}
          />
          <h3>
            <TerminalIp ip={terminal.ipAddress} />
          </h3>
        </label>
        <Pill tone={terminal.online ? "success" : undefined}>
          {terminal.online ? "在线" : "离线"}
        </Pill>
      </div>
      <dl className="resource-details">
        <div>
          <dt>操作系统</dt>
          <dd>{terminalOsLabel(terminal.platform, terminal.osVersion)}</dd>
        </div>
        <div>
          <dt>架构 · TCode 版本</dt>
          <dd>
            {terminal.architecture} · {terminal.appVersion}
          </dd>
        </div>
        <div>
          <dt>模型同步</dt>
          <dd>
            <Pill tone={synchronized ? "success" : undefined}>
              {synchronized ? "已同步" : "等待同步"}
            </Pill>
            {terminal.modelVersion ? " · 版本 " + terminal.modelVersion.revision : ""}
          </dd>
        </div>
        <div>
          <dt>最近连接</dt>
          <dd>{formatDateTime(terminal.lastSeenAt, "zh-CN")}</dd>
        </div>
      </dl>
      <details className="legacy-details card-meta">
        <summary>终端详情</summary>
        <dl className="kv">
          <dt>安装标识</dt>
          <dd className="mono">{terminal.id}</dd>
          <dt>首次登记</dt>
          <dd>{formatDateTime(terminal.firstSeenAt, "zh-CN")}</dd>
        </dl>
      </details>
    </article>
  );
}
export function TerminalsPage({
  onMessageSelected,
}: {
  onMessageSelected: (ids: string[]) => void;
}) {
  const state = useAsync(api.terminals);
  const ipUsers = useIpUsers();
  const [filters, setFilters] = useState<TerminalFilters>({
    query: "",
    status: "all",
    platform: "all",
    architecture: "all",
  });
  const [selected, setSelected] = useState<string[]>([]);
  useEffect(() => {
    const timer = setInterval(state.reload, 10000);
    return () => clearInterval(timer);
  }, [state.reload]);
  const update = (partial: Partial<TerminalFilters>) =>
    setFilters((current) => ({ ...current, ...partial }));
  const selectedSet = new Set(selected);
  return (
    <PageFrame
      title="终端管理"
      subtitle="查看已登记终端、连接情况和模型同步状态，选择终端后发送通知。"
      actions={
        <>
          <RefreshButton
            loading={state.loading}
            onClick={() => {
              state.reload();
              ipUsers.reload();
            }}
          />
          <button
            type="button"
            className="btn btn--primary"
            onClick={() => onMessageSelected(selected)}
          >
            <Send size={16} />
            {selected.length ? "向所选终端发消息" : "发送消息"}
          </button>
        </>
      }
    >
      <section className="service-banner">
        <span className="purpose-card__icon">
          <Monitor size={22} />
        </span>
        <div className="service-banner__body">
          <h2>仅登记必要终端信息</h2>
          <p>
            IP、系统、架构、TCode 版本与模型同步状态。页面每 10 秒刷新，在线状态按最近心跳判断。
          </p>
        </div>
      </section>
      <IpUserStatus />
      <div className="filter-bar">
        <Field label="搜索终端">
          {(id) => (
            <input
              id={id}
              type="search"
              className="input"
              placeholder="IP、人名、系统、版本或安装标识"
              value={filters.query}
              onChange={(event) => update({ query: event.target.value })}
            />
          )}
        </Field>
        <Field label="连接状态">
          {(id) => (
            <select
              id={id}
              className="input"
              value={filters.status}
              onChange={(event) => update({ status: event.target.value })}
            >
              <option value="all">全部状态</option>
              <option value="online">在线</option>
              <option value="offline">离线</option>
            </select>
          )}
        </Field>
        <Field label="操作系统">
          {(id) => (
            <select
              id={id}
              className="input"
              value={filters.platform}
              onChange={(event) => update({ platform: event.target.value })}
            >
              <option value="all">全部系统</option>
              {Object.entries(TERMINAL_PLATFORMS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="架构">
          {(id) => (
            <select
              id={id}
              className="input"
              value={filters.architecture}
              onChange={(event) => update({ architecture: event.target.value })}
            >
              <option value="all">全部架构</option>
              {[...new Set(state.data?.terminals.map((terminal) => terminal.architecture) ?? [])]
                .sort()
                .map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
            </select>
          )}
        </Field>
      </div>
      <AsyncView state={state}>
        {({ terminals, modelVersion }) => {
          const filtered = filterTerminals(terminals, filters, ipUsers.users);
          const validSelected = selected.filter((id) =>
            terminals.some((terminal) => terminal.id === id),
          );
          return (
            <>
              <div className="selection-bar">
                <span>
                  共 {terminals.length} 个终端 · 在线{" "}
                  {terminals.filter((terminal) => terminal.online).length} 个 · 已选{" "}
                  {validSelected.length} 个
                </span>
                <button
                  type="button"
                  className="btn btn--sm"
                  disabled={!filtered.length}
                  onClick={() =>
                    setSelected(
                      selectVisibleTerminals(
                        selected,
                        filtered.map((terminal) => terminal.id),
                      ),
                    )
                  }
                >
                  勾选筛选结果
                </button>
                <button
                  type="button"
                  className="btn btn--ghost btn--sm"
                  disabled={!selected.length}
                  onClick={() => setSelected([])}
                >
                  清空选择
                </button>
              </div>
              {filtered.length ? (
                <div className="terminal-grid">
                  {filtered.map((terminal) => (
                    <TerminalCard
                      key={terminal.id}
                      terminal={terminal}
                      current={modelVersion}
                      selected={selectedSet.has(terminal.id)}
                      onSelect={(checked) =>
                        setSelected((current) =>
                          checked
                            ? selectVisibleTerminals(current, [terminal.id])
                            : current.filter((id) => id !== terminal.id),
                        )
                      }
                    />
                  ))}
                </div>
              ) : (
                <div className="panel empty">
                  <h3>{terminals.length ? "没有匹配的终端" : "还没有终端登记"}</h3>
                  <p className="muted">
                    {terminals.length
                      ? "调整筛选条件或清空搜索。"
                      : "TCode 连接此 Hub 后，将自动出现在这里。"}
                  </p>
                </div>
              )}
            </>
          );
        }}
      </AsyncView>
    </PageFrame>
  );
}
