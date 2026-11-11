import { DeleteOutlined, SendOutlined } from "../../components/icons.js";
import { App, Button, Checkbox, Input, Select, Table } from "antd";
import { useMemo, useState } from "react";
import { api } from "../../api/endpoints.js";
import type { TerminalEntry } from "../../api/types.js";
import { DataState, EmptyState } from "../../components/DataState.js";
import { PageHeader } from "../../components/PageHeader.js";
import { Panel } from "../../components/Panel.js";
import { RefreshButton } from "../../components/RefreshButton.js";
import { StatStrip } from "../../components/StatStrip.js";
import { Toolbar } from "../../components/Toolbar.js";
import { refreshIpUsers, useIpUsers } from "../../hooks/useIpUsers.js";
import { useAsync } from "../../hooks/useAsync.js";
import { useAutoRefresh } from "../../hooks/useAutoRefresh.js";
import {
  filterTerminals,
  hasActiveFilters,
  selectVisibleTerminals,
  sharedIpCounts,
  TERMINAL_PLATFORMS,
  type TerminalFilters,
} from "../../lib/terminalFilters.js";
import { splitRemovable } from "../../lib/terminalRemoval.js";
import { TerminalRemovalDialog, type RemovalTarget } from "./TerminalRemovalDialog.js";
import { terminalColumns } from "./terminalColumns.js";

const REFRESH_INTERVAL_MS = 10_000;
const DEFAULT_PAGE_SIZE = 20;
const PAGE_SIZE_OPTIONS = [DEFAULT_PAGE_SIZE, 50, 100];
const COLLECTION_SCOPE =
  "仅登记安装标识、连接 IP、系统与架构、TCode 版本和同步时间，不收集用户、工作区、会话、文件或模型内容。";

const DEFAULT_FILTERS: TerminalFilters = {
  query: "",
  status: "all",
  platform: "all",
  architecture: "all",
  sharedIpOnly: false,
};

const STATUS_OPTIONS = [
  { value: "all", label: "全部状态" },
  { value: "online", label: "在线" },
  { value: "offline", label: "离线" },
];

const PLATFORM_OPTIONS = [
  { value: "all", label: "全部系统" },
  ...Object.entries(TERMINAL_PLATFORMS).map(([value, label]) => ({ value, label })),
];

export function TerminalsPage({
  onMessageSelected,
}: {
  onMessageSelected: (ids: string[]) => void;
}) {
  const { message } = App.useApp();
  const state = useAsync(api.terminals);
  const ipUsers = useIpUsers();
  const [filters, setFilters] = useState<TerminalFilters>(DEFAULT_FILTERS);
  const [selected, setSelected] = useState<string[]>([]);
  const [removal, setRemoval] = useState<RemovalTarget | null>(null);
  useAutoRefresh(state.reload, REFRESH_INTERVAL_MS, state.loading);

  const update = (partial: Partial<TerminalFilters>) =>
    setFilters((current) => ({ ...current, ...partial }));
  const refresh = () => {
    state.reload();
    void refreshIpUsers();
  };

  const terminals = state.data?.terminals ?? [];
  const architectureOptions = [
    { value: "all", label: "全部架构" },
    ...[...new Set(terminals.map((terminal) => terminal.architecture))]
      .sort()
      .map((value) => ({ value, label: value })),
  ];
  // 终端被清理后，已选 id 不再属于当前列表：计数与发送都只认当前仍存在的终端。
  const knownIds = new Set(terminals.map((terminal) => terminal.id));
  const validSelected = selected.filter((id) => knownIds.has(id));
  const sharedIps = useMemo(() => sharedIpCounts(terminals), [terminals]);

  const deleteSelected = () => {
    const { removableIds, skippedOnline } = splitRemovable(terminals, validSelected);
    if (removableIds.length === 0) {
      message.warning("所选终端都在线，不能删除");
      return;
    }
    setRemoval({ kind: "delete", ids: removableIds, skippedOnline });
  };

  return (
    <>
      <PageHeader title="终端管理" hint={COLLECTION_SCOPE}>
        <Button icon={<DeleteOutlined />} onClick={() => setRemoval({ kind: "cleanup" })}>
          清理长期离线终端
        </Button>
      </PageHeader>
      <DataState state={state}>
        {({ terminals: all, modelVersion }) => {
          const filtered = filterTerminals(all, filters, ipUsers.users, sharedIps);
          return (
            <>
              <StatStrip
                label="终端统计"
                items={[
                  { key: "total", label: "已登记终端", value: all.length },
                  {
                    key: "online",
                    label: "在线终端",
                    value: all.filter((terminal) => terminal.online).length,
                  },
                  {
                    key: "revision",
                    label: "Hub 当前模型版本",
                    value: modelVersion.revision,
                    hint: "终端版本与它一致才算已同步",
                  },
                ]}
              />
              <Toolbar
                actions={
                  <>
                    <Button
                      danger
                      icon={<DeleteOutlined />}
                      disabled={validSelected.length === 0}
                      onClick={deleteSelected}
                    >
                      {validSelected.length > 0
                        ? `删除所选（已选 ${validSelected.length}）`
                        : "删除所选"}
                    </Button>
                    <Button
                      type="primary"
                      icon={<SendOutlined />}
                      onClick={() => onMessageSelected(validSelected)}
                    >
                      {validSelected.length > 0
                        ? `发送消息（已选 ${validSelected.length}）`
                        : "发送消息"}
                    </Button>
                  </>
                }
              >
                <Input.Search
                  className="toolbar__search"
                  allowClear
                  placeholder="搜索 IP、人名、系统、版本、安装标识"
                  aria-label="搜索终端"
                  value={filters.query}
                  onChange={(event) => update({ query: event.target.value })}
                />
                <Select
                  aria-label="连接状态"
                  value={filters.status}
                  options={STATUS_OPTIONS}
                  onChange={(status) => update({ status })}
                />
                <Select
                  aria-label="操作系统"
                  value={filters.platform}
                  options={PLATFORM_OPTIONS}
                  onChange={(platform) => update({ platform })}
                />
                <Select
                  aria-label="架构"
                  value={filters.architecture}
                  options={architectureOptions}
                  onChange={(architecture) => update({ architecture })}
                />
                <Checkbox
                  checked={filters.sharedIpOnly}
                  onChange={(event) => update({ sharedIpOnly: event.target.checked })}
                >
                  仅看同 IP 多终端
                </Checkbox>
                <RefreshButton loading={state.loading} onClick={refresh} />
              </Toolbar>
              <Panel
                flush
                title={
                  hasActiveFilters(filters)
                    ? `筛选结果 ${filtered.length} / ${all.length} 台`
                    : `终端列表 ${all.length} 台`
                }
                extra={
                  <>
                    <span className="muted" role="status">
                      已选 {validSelected.length} 台
                    </span>
                    <Button
                      size="small"
                      disabled={filtered.length === 0}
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
                    </Button>
                    <Button
                      size="small"
                      disabled={validSelected.length === 0}
                      onClick={() => setSelected([])}
                    >
                      清空选择
                    </Button>
                  </>
                }
              >
                <Table<TerminalEntry>
                  rowKey="id"
                  size="small"
                  columns={terminalColumns(modelVersion, {
                    sharedIps,
                    onDelete: (terminal) =>
                      setRemoval({ kind: "delete", ids: [terminal.id], skippedOnline: 0 }),
                  })}
                  dataSource={filtered}
                  tableLayout="fixed"
                  scroll={{ x: 1156 }}
                  pagination={
                    filtered.length > DEFAULT_PAGE_SIZE
                      ? {
                          defaultPageSize: DEFAULT_PAGE_SIZE,
                          pageSizeOptions: PAGE_SIZE_OPTIONS,
                          showSizeChanger: true,
                        }
                      : false
                  }
                  rowSelection={{
                    selectedRowKeys: selected,
                    columnWidth: 40,
                    getCheckboxProps: (terminal) => ({ "aria-label": `选择终端 ${terminal.id}` }),
                    onSelect: (terminal, checked) =>
                      setSelected((current) =>
                        checked
                          ? selectVisibleTerminals(current, [terminal.id])
                          : current.filter((id) => id !== terminal.id),
                      ),
                    onSelectAll: (checked, _rows, changed) => {
                      const ids = changed.map((terminal) => terminal.id);
                      setSelected((current) =>
                        checked
                          ? selectVisibleTerminals(current, ids)
                          : current.filter((id) => !ids.includes(id)),
                      );
                    },
                  }}
                  locale={{
                    emptyText: all.length ? (
                      <EmptyState
                        title="没有符合筛选条件的终端"
                        action={
                          <Button onClick={() => setFilters(DEFAULT_FILTERS)}>清除筛选</Button>
                        }
                      />
                    ) : (
                      <EmptyState title="还没有终端登记，TCode 连接此 Hub 后会自动出现在这里" />
                    ),
                  }}
                />
              </Panel>
            </>
          );
        }}
      </DataState>
      {removal ? (
        <TerminalRemovalDialog
          target={removal}
          onDone={refresh}
          onClosed={() => setRemoval(null)}
        />
      ) : null}
    </>
  );
}
