import { Button } from "antd";
import type { TableColumnsType } from "antd";
import type { ModelVersion, TerminalEntry } from "../../api/types.js";
import { IdText } from "../../components/IdText.js";
import { ColumnTitle } from "../../components/InfoTip.js";
import { StatusTag } from "../../components/StatusTag.js";
import { RowActions } from "../../components/Toolbar.js";
import { IpUserHeader, TerminalIp } from "../../components/TerminalIp.js";
import { formatDateTime } from "../../lib/format.js";
import { isModelSynchronized, terminalOsLabel } from "../../lib/terminalFilters.js";

const ONLINE_RULE = "最近 45 秒内有心跳的终端显示为在线，口径与 Hub 服务端一致。";
const SYNC_RULE = "在线终端通常在 30 秒内同步；Hub 暂时不可达时，终端使用已保存的配置继续工作。";
const DELETE_RULE = "在线终端不能删除：它的下一次心跳会立即重新登记；离线后即可删除。";

interface TerminalColumnOptions {
  /** 同一 IP 下有多台终端的计数，用于 IP 旁的提示标签。 */
  sharedIps: ReadonlyMap<string, number>;
  onDelete: (terminal: TerminalEntry) => void;
}

export function terminalColumns(
  current: ModelVersion,
  { sharedIps, onDelete }: TerminalColumnOptions,
): TableColumnsType<TerminalEntry> {
  return [
    {
      title: <IpUserHeader />,
      key: "ip",
      width: 140,
      render: (_, terminal) => (
        <TerminalIp
          ip={terminal.ipAddress}
          sharedCount={terminal.ipAddress ? sharedIps.get(terminal.ipAddress) : undefined}
        />
      ),
    },
    {
      title: <ColumnTitle title="状态" tip={ONLINE_RULE} />,
      key: "status",
      width: 72,
      render: (_, terminal) => (
        <StatusTag tone={terminal.online ? "success" : "neutral"}>
          {terminal.online ? "在线" : "离线"}
        </StatusTag>
      ),
    },
    {
      title: "系统",
      key: "os",
      width: 148,
      render: (_, terminal) => (
        <span className="wrap-anywhere">
          {terminalOsLabel(terminal.platform, terminal.osVersion)}
        </span>
      ),
    },
    { title: "架构", dataIndex: "architecture", width: 72 },
    {
      title: "版本",
      dataIndex: "appVersion",
      width: 76,
      render: (version: string) => <span className="mono">{version}</span>,
    },
    {
      title: <ColumnTitle title="模型同步" tip={SYNC_RULE} />,
      key: "sync",
      width: 140,
      render: (_, terminal) => (
        <span className="cell-inline">
          <StatusTag tone={isModelSynchronized(terminal, current) ? "success" : "neutral"}>
            {isModelSynchronized(terminal, current) ? "已同步" : "等待同步"}
          </StatusTag>
          {terminal.modelVersion ? (
            <span className="muted numeric">版本 {terminal.modelVersion.revision}</span>
          ) : null}
        </span>
      ),
    },
    {
      title: "最近连接",
      dataIndex: "lastSeenAt",
      width: 140,
      defaultSortOrder: "descend",
      sortDirections: ["descend", "ascend"],
      sorter: (a, b) => a.lastSeenAt - b.lastSeenAt,
      render: (timestamp: number) => <span className="numeric">{formatDateTime(timestamp)}</span>,
    },
    {
      title: "首次登记",
      dataIndex: "firstSeenAt",
      width: 140,
      sortDirections: ["descend", "ascend"],
      sorter: (a, b) => a.firstSeenAt - b.firstSeenAt,
      render: (timestamp: number) => <span className="numeric">{formatDateTime(timestamp)}</span>,
    },
    {
      title: "安装标识",
      dataIndex: "id",
      width: 124,
      render: (id: string) => <IdText value={id} label="安装标识" maxLength={13} />,
    },
    {
      title: <ColumnTitle title="操作" tip={DELETE_RULE} />,
      key: "actions",
      width: 64,
      render: (_, terminal) => (
        <RowActions>
          <Button
            type="link"
            size="small"
            danger
            disabled={terminal.online}
            aria-label={`删除终端 ${terminal.id}${terminal.online ? "（在线，不能删除）" : ""}`}
            onClick={() => onDelete(terminal)}
          >
            删除
          </Button>
        </RowActions>
      ),
    },
  ];
}
