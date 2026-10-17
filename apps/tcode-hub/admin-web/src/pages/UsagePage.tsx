import { useCallback, useEffect, useState } from "react";
import { api } from "../api/endpoints.js";
import { PageFrame } from "../components/PageFrame.js";
import { RefreshButton } from "../components/RefreshButton.js";
import { TerminalIp, IpUserStatus, useIpUsers } from "../components/TerminalIp.js";
import { AsyncView, Field, Notice } from "../components/ui.js";
import { useAsync } from "../hooks/useAsync.js";
import {
  terminalOsLabel,
  terminalPlatformLabel,
  TERMINAL_PLATFORMS,
} from "../lib/terminalFilters.js";

const GROUPS = {
  terminal: "终端",
  day: "日期",
  model: "模型",
  provider: "供应商",
  platform: "平台",
  version: "客户端版本",
};
const SORTS = {
  requestCount: "请求次数",
  totalTokens: "总 Token",
  inputTokens: "输入 Token",
  outputTokens: "输出 Token",
  durationMs: "总耗时",
  averageDurationMs: "平均耗时",
  errorRate: "失败率",
  errorCount: "失败次数",
};
const number = (value: number) =>
  new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 1 }).format(value);
const duration = (value: number) => `${number(value / 1000)} 秒`;
function initialFilters(): Record<string, string> {
  const end = new Date(Date.now() + 8 * 3_600_000);
  return {
    from: new Date(end.getTime() - 6 * 86_400_000).toISOString().slice(0, 10),
    to: end.toISOString().slice(0, 10),
    groupBy: "terminal",
    sort: "requestCount",
    order: "desc",
    page: "1",
    pageSize: "25",
  };
}

export function UsagePage() {
  const [filters, setFilters] = useState(initialFilters);
  const load = useCallback(
    () =>
      api.usage(new URLSearchParams(Object.entries(filters).filter(([, value]) => value !== ""))),
    [filters],
  );
  const state = useAsync(load);
  const ipUsers = useIpUsers();
  useEffect(() => {
    const timer = setInterval(state.reload, 30_000);
    return () => clearInterval(timer);
  }, [state.reload]);
  const update = (key: string, value: string) =>
    setFilters((current) => ({ ...current, [key]: value, page: "1" }));
  const select = (
    label: string,
    key: string,
    options: { value: string; label: string }[],
    all = false,
  ) => (
    <Field label={label}>
      {(id) => (
        <select
          id={id}
          className="input"
          value={filters[key] ?? ""}
          onChange={(event) => update(key, event.target.value)}
        >
          {all && <option value="">全部</option>}
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
  const models = state.data?.models ?? [];
  const terminals = state.data?.terminals ?? [];
  return (
    <PageFrame
      title="使用统计"
      subtitle="客户端自动上报模型用量，每 30 秒刷新。统计日期按北京时间计算。"
      actions={
        <RefreshButton
          loading={state.loading}
          onClick={() => {
            state.reload();
            ipUsers.reload();
          }}
        />
      }
    >
      <Notice>
        仅统计模型、次数、Token、耗时和结果，不收集对话、文件路径或密钥。人名标签来自当前 IP
        对照，不代表历史使用人。旧客户端升级后才会自动上报，本地仍保留的用量会补传。
      </Notice>
      <IpUserStatus />
      <section className="usage-filters" aria-label="统计筛选">
        {[
          { key: "from", label: "开始日期" },
          { key: "to", label: "结束日期" },
        ].map(({ key, label }) => (
          <Field key={key} label={label}>
            {(id) => (
              <input
                id={id}
                className="input"
                type="date"
                value={filters[key]}
                onChange={(event) => update(key, event.target.value)}
              />
            )}
          </Field>
        ))}
        {select(
          "终端",
          "terminalId",
          terminals.map((terminal) => ({
            value: terminal.id,
            label: [
              terminal.ipAddress ?? "未知 IP",
              ...(terminal.ipAddress ? (ipUsers.users[terminal.ipAddress] ?? []) : []),
              terminal.id.slice(0, 8),
            ].join(" · "),
          })),
          true,
        )}
        {select(
          "供应商",
          "providerId",
          [...new Set(models.map((model) => model.providerId))].map((value) => ({
            value,
            label: value,
          })),
          true,
        )}
        {select(
          "模型",
          "modelId",
          [...new Set(models.map((model) => model.modelId))].map((value) => ({
            value,
            label: value,
          })),
          true,
        )}
        {select(
          "平台",
          "platform",
          Object.entries(TERMINAL_PLATFORMS).map(([value, label]) => ({ value, label })),
          true,
        )}
        {select(
          "客户端版本",
          "appVersion",
          (state.data?.versions ?? []).map((value) => ({ value, label: value })),
          true,
        )}
        {select(
          "分组维度",
          "groupBy",
          Object.entries(GROUPS).map(([value, label]) => ({ value, label })),
        )}
        {select(
          "排序指标",
          "sort",
          Object.entries(SORTS).map(([value, label]) => ({ value, label })),
        )}
        {select("排序方向", "order", [
          { value: "desc", label: "从高到低" },
          { value: "asc", label: "从低到高" },
        ])}
        <button type="button" className="btn" onClick={() => setFilters(initialFilters())}>
          重置筛选
        </button>
      </section>
      <AsyncView state={state}>
        {(data) => (
          <>
            <section className="usage-summary" aria-label="用量汇总">
              {[
                ["请求次数", number(data.summary.requestCount)],
                ["总 Token", number(data.summary.totalTokens)],
                [
                  "输入 / 输出 Token",
                  `${number(data.summary.inputTokens)} / ${number(data.summary.outputTokens)}`,
                ],
                ["失败率", `${number(data.summary.errorRate * 100)}%`],
                ["平均耗时", duration(data.summary.averageDurationMs)],
                [
                  "平均首 Token",
                  data.summary.averageTtftMs === null
                    ? "暂无数据"
                    : duration(data.summary.averageTtftMs),
                ],
              ].map(([label, value]) => (
                <article className="metric-card" key={label}>
                  <span className="muted">{label}</span>
                  <strong>{value}</strong>
                </article>
              ))}
            </section>
            {data.summary.requestCount === 0 ? (
              <section className="resource-card">
                <h2>暂无使用统计</h2>
                <p className="muted">
                  当前筛选范围内还没有客户端用量。升级客户端并使用模型后会自动上报，也可以调整日期或筛选条件。
                </p>
              </section>
            ) : (
              <>
                <section className="resource-card usage-trend">
                  <h2>每日请求趋势</h2>
                  <div className="usage-trend__rows">
                    {data.trend.map((day) => (
                      <div className="usage-trend__row" key={day.key}>
                        <span>{day.key}</span>
                        <span className="usage-trend__track">
                          <span
                            style={{
                              width: `${(day.requestCount / Math.max(1, ...data.trend.map((item) => item.requestCount))) * 100}%`,
                            }}
                          />
                        </span>
                        <span>{number(day.requestCount)} 次</span>
                      </div>
                    ))}
                  </div>
                </section>
                <section className="resource-card usage-results">
                  <h2>按{GROUPS[data.groupBy]}分析</h2>
                  <p className="muted">
                    共 {number(data.total)} 组 · 所有数值均来自客户端已确认的上报事实
                  </p>
                  <div
                    className="usage-table-scroll"
                    tabIndex={0}
                    role="region"
                    aria-label="使用统计明细，可横向滚动"
                  >
                    <table className="usage-table">
                      <thead>
                        <tr>
                          {[
                            "分组",
                            "请求",
                            "成功 / 失败 / 取消",
                            "总 Token",
                            "输入 / 输出",
                            "缓存读 / 写",
                            "推理 Token",
                            "重试",
                            "总耗时",
                            "平均耗时",
                            "失败率",
                          ].map((label) => (
                            <th key={label}>{label}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {data.rows.map((row) => {
                          const terminal =
                            data.groupBy === "terminal"
                              ? data.terminals.find((item) => item.id === row.key)
                              : undefined;
                          return (
                            <tr key={row.key}>
                              <td>
                                {terminal ? (
                                  <>
                                    <TerminalIp ip={terminal.ipAddress} />
                                    <small className="muted">
                                      {terminalOsLabel(terminal.platform, terminal.osVersion)} ·{" "}
                                      {terminal.appVersion}
                                    </small>
                                    <small className="mono muted">{terminal.id}</small>
                                  </>
                                ) : data.groupBy === "platform" ? (
                                  terminalPlatformLabel(row.key as keyof typeof TERMINAL_PLATFORMS)
                                ) : (
                                  row.key
                                )}
                              </td>
                              <td>{number(row.requestCount)}</td>
                              <td>
                                {number(row.successCount)} / {number(row.errorCount)} /{" "}
                                {number(row.cancelledCount)}
                              </td>
                              <td>{number(row.totalTokens)}</td>
                              <td>
                                {number(row.inputTokens)} / {number(row.outputTokens)}
                              </td>
                              <td>
                                {number(row.cacheReadTokens)} / {number(row.cacheWriteTokens)}
                              </td>
                              <td>{number(row.reasoningTokens)}</td>
                              <td>{number(row.retryCount)}</td>
                              <td>{duration(row.durationMs)}</td>
                              <td>{duration(row.averageDurationMs)}</td>
                              <td>{number(row.errorRate * 100)}%</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  <div className="usage-pagination">
                    <span>
                      第 {data.page} / {Math.max(1, Math.ceil(data.total / data.pageSize))} 页
                    </span>
                    <button
                      type="button"
                      className="btn"
                      disabled={data.page <= 1 || state.loading}
                      onClick={() =>
                        setFilters((current) => ({ ...current, page: String(data.page - 1) }))
                      }
                    >
                      上一页
                    </button>
                    <button
                      type="button"
                      className="btn"
                      disabled={data.page * data.pageSize >= data.total || state.loading}
                      onClick={() =>
                        setFilters((current) => ({ ...current, page: String(data.page + 1) }))
                      }
                    >
                      下一页
                    </button>
                  </div>
                </section>
              </>
            )}
          </>
        )}
      </AsyncView>
    </PageFrame>
  );
}
