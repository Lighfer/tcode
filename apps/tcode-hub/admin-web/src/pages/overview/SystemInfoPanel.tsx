import { useId, useState } from "react";
import type { HubOverview } from "../../api/types.js";
import { DownOutlined } from "../../components/icons.js";
import { KeyValueList, type KeyValueItem } from "../../components/KeyValueList.js";
import type { AsyncState } from "../../hooks/useAsync.js";
import { formatBytes, formatDuration } from "../../lib/format.js";
import { BlockState } from "./BlockState.js";

function systemItems(overview: HubOverview): KeyValueItem[] {
  const path = (key: string, label: string, value: string): KeyValueItem => ({
    key,
    label,
    value,
    copyValue: value,
    mono: true,
  });
  return [
    path("dataDir", "数据目录", overview.dataDir),
    path("staticDir", "静态文件目录", overview.staticDir),
    path("db", "数据库路径", overview.database.path),
    { key: "schema", label: "数据库结构版本", value: overview.database.schemaVersion },
    { key: "node", label: "Node 版本", value: overview.runtime.nodeVersion },
    {
      key: "publicUrl",
      label: "公开访问地址",
      value: overview.publicUrl ?? "未设置",
      copyValue: overview.publicUrl ?? undefined,
      mono: true,
    },
    {
      key: "metadata",
      label: "更新索引文件",
      value: overview.updateMetadataFiles.join("、") || "尚未上传",
      mono: true,
    },
    { key: "upload", label: "单次上传上限", value: formatBytes(overview.maxUploadBytes) },
  ];
}

function summaryText(state: AsyncState<HubOverview>): string {
  if (state.data) {
    const { hubVersion, uptimeSeconds } = state.data.runtime;
    const version = hubVersion ? `Hub ${hubVersion}` : "Hub";
    return `${version} · 已运行 ${formatDuration(uptimeSeconds)}`;
  }
  return state.error !== undefined ? "读取失败" : "加载中…";
}

/** 排查用的系统信息：默认折叠，折叠头就给出 Hub 版本与运行时长。 */
export function SystemInfoPanel({ state }: { state: AsyncState<HubOverview> }) {
  const [expanded, setExpanded] = useState(false);
  const bodyId = useId();
  return (
    <section className="panel system-info">
      <button
        type="button"
        className="system-info__toggle"
        aria-expanded={expanded}
        aria-controls={bodyId}
        onClick={() => setExpanded((current) => !current)}
      >
        <span className="panel__title">系统信息</span>
        <span className="muted">{summaryText(state)}</span>
        <span
          className={
            expanded ? "system-info__chevron system-info__chevron--open" : "system-info__chevron"
          }
        >
          <DownOutlined />
        </span>
      </button>
      <div id={bodyId} className="system-info__body" hidden={!expanded}>
        <BlockState state={state}>
          {(overview) => <KeyValueList items={systemItems(overview)} />}
        </BlockState>
      </div>
    </section>
  );
}
