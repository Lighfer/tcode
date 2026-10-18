import { Button, Input, Table, type TableColumnsType } from "antd";
import { useState } from "react";
import type { TerminalEntry } from "../../api/types.js";
import { EmptyState } from "../../components/DataState.js";
import type { FieldAria } from "../../components/Field.js";
import { StatusTag } from "../../components/StatusTag.js";
import { IpUserHeader, TerminalIp } from "../../components/TerminalIp.js";
import { useIpUsers } from "../../hooks/useIpUsers.js";
import {
  filterTerminals,
  selectVisibleTerminals,
  terminalOsLabel,
} from "../../lib/terminalFilters.js";

const COLUMNS: TableColumnsType<TerminalEntry> = [
  {
    title: <IpUserHeader title="IP 与使用人" />,
    key: "ip",
    render: (_, terminal) => <TerminalIp ip={terminal.ipAddress} />,
  },
  {
    title: "状态",
    key: "status",
    width: 84,
    render: (_, terminal) => (
      <StatusTag tone={terminal.online ? "success" : "neutral"}>
        {terminal.online ? "在线" : "离线"}
      </StatusTag>
    ),
  },
  {
    title: "系统与版本",
    key: "os",
    render: (_, terminal) => (
      <span className="wrap-anywhere">
        {terminalOsLabel(terminal.platform, terminal.osVersion)} / {terminal.appVersion}
      </span>
    ),
  },
];

interface RecipientPickerProps {
  terminals: readonly TerminalEntry[];
  /** 仍在登记列表中的已选终端。 */
  selectedIds: readonly string[];
  /** 已选但已不在登记列表中、发送时会被忽略的终端数。 */
  ignoredCount: number;
  /** 整个选择器作为一个表单字段：id 与校验未通过时的无障碍属性由第一个可操作的输入（搜索框）承载。 */
  id: string;
  aria: FieldAria;
  onChange: (ids: string[]) => void;
}

/** 指定终端的收件人选择：可搜索，筛选不会移除已勾选的终端。 */
export function RecipientPicker({
  terminals,
  selectedIds,
  ignoredCount,
  id,
  aria,
  onChange,
}: RecipientPickerProps) {
  const [query, setQuery] = useState("");
  const { users } = useIpUsers();
  const visible = filterTerminals(
    terminals,
    { query, status: "all", platform: "all", architecture: "all", sharedIpOnly: false },
    users,
  );
  return (
    <div
      className={
        aria["aria-invalid"] ? "recipient-picker recipient-picker--invalid" : "recipient-picker"
      }
    >
      <div className="recipient-picker__bar">
        <Input.Search
          id={id}
          {...aria}
          allowClear
          placeholder="搜索 IP、人名、系统、版本、安装标识"
          aria-label="搜索收件终端"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <span className="muted" role="status">
          已选 {selectedIds.length} 台
        </span>
        <Button
          size="small"
          disabled={visible.length === 0}
          onClick={() =>
            onChange(
              selectVisibleTerminals(
                selectedIds,
                visible.map((terminal) => terminal.id),
              ),
            )
          }
        >
          选择筛选结果
        </Button>
        <Button size="small" disabled={selectedIds.length === 0} onClick={() => onChange([])}>
          清空
        </Button>
        {ignoredCount > 0 ? (
          <span className="muted recipient-picker__note" role="status">
            另有 {ignoredCount} 台已不在登记列表中，发送时会忽略
          </span>
        ) : null}
      </div>
      <Table<TerminalEntry>
        rowKey="id"
        size="small"
        columns={COLUMNS}
        dataSource={visible}
        pagination={false}
        scroll={{ x: "max-content", y: 260 }}
        locale={{
          emptyText: (
            <EmptyState title={terminals.length ? "没有符合搜索条件的终端" : "还没有终端登记"} />
          ),
        }}
        rowSelection={{
          selectedRowKeys: [...selectedIds],
          columnWidth: 40,
          getCheckboxProps: (terminal) => ({ "aria-label": `选择终端 ${terminal.id}` }),
          onSelect: (terminal, checked) =>
            onChange(
              checked
                ? selectVisibleTerminals(selectedIds, [terminal.id])
                : selectedIds.filter((id) => id !== terminal.id),
            ),
          onSelectAll: (checked, _rows, changed) => {
            const ids = changed.map((terminal) => terminal.id);
            onChange(
              checked
                ? selectVisibleTerminals(selectedIds, ids)
                : selectedIds.filter((id) => !ids.includes(id)),
            );
          },
        }}
      />
    </div>
  );
}
