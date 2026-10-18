import { ReloadOutlined } from "../../components/icons.js";
import { App, Button, Input, Select, Switch, Table } from "antd";
import type { TableColumnsType } from "antd";
import { useState } from "react";
import { api } from "../../api/endpoints.js";
import type { OfficialMirrorStatus } from "../../api/types.js";
import { DataState, EmptyState } from "../../components/DataState.js";
import { Panel } from "../../components/Panel.js";
import { SettingRow } from "../../components/SettingRow.js";
import { StatusTag } from "../../components/StatusTag.js";
import { useAction } from "../../hooks/useAction.js";
import type { AsyncState } from "../../hooks/useAsync.js";
import { formatDateTime } from "../../lib/format.js";

type MirroredPlugin = OfficialMirrorStatus["plugins"][number];

const VISIBILITY_OPTIONS = [
  { value: "visible", label: "市场可见" },
  { value: "hidden", label: "已隐藏" },
];

/** 官方插件镜像：开关、手动刷新目录，以及逐个插件的市场显示控制。 */
export function MirrorPanel({ state }: { state: AsyncState<OfficialMirrorStatus> }) {
  const { message } = App.useApp();
  const { busy, run } = useAction();
  const [search, setSearch] = useState("");
  const [visibility, setVisibility] = useState<string | undefined>();

  const update = async (task: () => Promise<unknown>, success: string) => {
    if (await run(task)) {
      message.success(success);
      state.reload();
    }
  };

  const columns = (disabled: boolean): TableColumnsType<MirroredPlugin> => [
    {
      title: "插件名称",
      dataIndex: "name",
      render: (name: string) => <span className="mono wrap-anywhere">{name}</span>,
    },
    { title: "版本", dataIndex: "version", width: 110 },
    {
      title: "安装包",
      dataIndex: "cached",
      width: 140,
      render: (cached: boolean) => (
        <StatusTag tone={cached ? "success" : "neutral"}>
          {cached ? "已缓存" : "安装时下载"}
        </StatusTag>
      ),
    },
    {
      title: "市场显示",
      dataIndex: "hidden",
      width: 120,
      render: (hidden: boolean) => (
        <StatusTag tone={hidden ? "neutral" : "success"}>{hidden ? "已隐藏" : "可见"}</StatusTag>
      ),
    },
    {
      title: "操作",
      key: "actions",
      width: 130,
      render: (_, plugin) => (
        <Button
          type="link"
          size="small"
          disabled={disabled}
          aria-label={`${plugin.hidden ? "显示" : "隐藏"} ${plugin.name}`}
          onClick={() =>
            void update(
              () => api.setMirroredPluginHidden(plugin.name, !plugin.hidden),
              plugin.hidden ? "已在市场显示" : "已从市场隐藏",
            )
          }
        >
          {plugin.hidden ? "显示在市场" : "隐藏"}
        </Button>
      ),
    },
  ];

  return (
    <Panel flush title="官方插件镜像">
      <DataState state={state}>
        {(mirror) => {
          const keyword = search.trim().toLowerCase();
          const visible = mirror.plugins.filter(
            (plugin) =>
              (keyword === "" || plugin.name.toLowerCase().includes(keyword)) &&
              (visibility === undefined || plugin.hidden === (visibility === "hidden")),
          );
          const disabled = busy || state.loading;
          return (
            <>
              <SettingRow
                title={
                  <>
                    允许 Hub 获取官方插件{" "}
                    <StatusTag tone={mirror.enabled ? "success" : "neutral"}>
                      {mirror.enabled ? "已开启" : "已关闭"}
                    </StatusTag>
                  </>
                }
                description="开启后由 Hub 访问官方来源，客户端继续只连接 Hub。默认关闭。"
                facts={[
                  {
                    label: "最近刷新",
                    value: `${
                      mirror.refreshedAt === null ? "尚未刷新" : formatDateTime(mirror.refreshedAt)
                    } · ${mirror.plugins.length} 个插件`,
                  },
                  {
                    label: "说明",
                    value:
                      "开启后可手动刷新目录，安装时按需下载并缓存已校验的包；关闭后停止上游请求，已有缓存仍可使用。同名本地发布包优先。",
                  },
                ]}
              >
                <Switch
                  checked={mirror.enabled}
                  disabled={disabled}
                  checkedChildren="开启"
                  unCheckedChildren="关闭"
                  aria-label="允许 Hub 获取官方插件"
                  onChange={(enabled) =>
                    void update(
                      () => api.setPluginMirror(enabled),
                      enabled ? "官方镜像已开启" : "官方镜像已关闭",
                    )
                  }
                />
                <Button
                  icon={<ReloadOutlined />}
                  disabled={!mirror.enabled || disabled}
                  onClick={() => void update(api.refreshPluginMirror, "官方镜像目录已刷新")}
                >
                  刷新官方目录
                </Button>
              </SettingRow>
              {mirror.plugins.length > 0 ? (
                <>
                  <div className="panel-toolbar">
                    <Input.Search
                      className="toolbar__search"
                      allowClear
                      placeholder="搜索插件名称"
                      aria-label="搜索官方插件"
                      value={search}
                      onChange={(event) => setSearch(event.target.value)}
                    />
                    <Select
                      className="toolbar__select"
                      allowClear
                      placeholder="全部显示状态"
                      aria-label="官方插件显示状态"
                      value={visibility}
                      options={VISIBILITY_OPTIONS}
                      onChange={(next: string | undefined) => setVisibility(next)}
                    />
                  </div>
                  <Table<MirroredPlugin>
                    rowKey="name"
                    size="small"
                    columns={columns(disabled)}
                    dataSource={visible}
                    tableLayout="fixed"
                    scroll={{ x: 600 }}
                    pagination={{ pageSize: 20, hideOnSinglePage: true, showSizeChanger: false }}
                    locale={{
                      emptyText: (
                        <EmptyState
                          title="没有匹配的官方插件"
                          action={
                            <Button
                              onClick={() => {
                                setSearch("");
                                setVisibility(undefined);
                              }}
                            >
                              清除筛选
                            </Button>
                          }
                        />
                      ),
                    }}
                  />
                  <div className="panel__footer">
                    <span className="muted">
                      隐藏仅调整客户端市场展示，不删除客户端已安装副本。
                    </span>
                  </div>
                </>
              ) : (
                <div className="panel__footer">
                  <span className="muted">
                    尚无镜像目录。开启后点击“刷新官方目录”获取可用插件。
                  </span>
                </div>
              )}
            </>
          );
        }}
      </DataState>
    </Panel>
  );
}
