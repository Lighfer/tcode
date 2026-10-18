import { UploadOutlined } from "../../components/icons.js";
import { App, Button, Input, Select, Table, Tag } from "antd";
import type { TableColumnsType } from "antd";
import { useState } from "react";
import { api } from "../../api/endpoints.js";
import type { PluginEntry } from "../../api/types.js";
import { useConfirm } from "../../components/ConfirmProvider.js";
import { EmptyState } from "../../components/DataState.js";
import { IdText } from "../../components/IdText.js";
import { Panel } from "../../components/Panel.js";
import { Toolbar } from "../../components/Toolbar.js";
import { formatBytes, formatDateTime } from "../../lib/format.js";

interface LocalPluginsPanelProps {
  plugins: readonly PluginEntry[];
  categories: readonly string[];
  onUpload: () => void;
  onChanged: () => void;
}

/** 本地发布的插件包：搜索、按分类筛选，并可下架。 */
export function LocalPluginsPanel({
  plugins,
  categories,
  onUpload,
  onChanged,
}: LocalPluginsPanelProps) {
  const { message } = App.useApp();
  const confirm = useConfirm();
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<string | undefined>();

  const keyword = search.trim().toLowerCase();
  const filtered = keyword !== "" || category !== undefined;
  const visible = plugins.filter(
    (plugin) =>
      (category === undefined || plugin.category === category) &&
      (keyword === "" || plugin.name.toLowerCase().includes(keyword)),
  );

  const remove = (plugin: PluginEntry) =>
    confirm({
      title: "下架本地插件",
      content: `“${plugin.name}”将不再出现在客户端市场；客户端已经安装的副本仍可使用。`,
      okText: "下架插件",
      danger: true,
      onConfirm: async () => {
        await api.removePlugin(plugin.name);
        message.success("插件已下架");
        onChanged();
      },
    });

  const columns: TableColumnsType<PluginEntry> = [
    {
      title: "插件名称",
      dataIndex: "name",
      render: (name: string) => <span className="mono wrap-anywhere">{name}</span>,
    },
    { title: "版本", dataIndex: "version", width: 110 },
    {
      title: "分类",
      dataIndex: "category",
      width: 110,
      render: (value: string | null) => (value ? <Tag variant="filled">{value}</Tag> : "—"),
    },
    {
      title: "大小",
      dataIndex: "size",
      width: 80,
      render: (size: number) => <span className="numeric">{formatBytes(size)}</span>,
    },
    {
      title: "SHA-256",
      dataIndex: "sha256",
      width: 170,
      render: (sha256: string) => <IdText value={sha256} label="SHA-256" maxLength={12} />,
    },
    {
      title: "插件目录",
      dataIndex: "archivePath",
      render: (path: string | null) =>
        path === null ? (
          <span className="muted">自动识别</span>
        ) : (
          <span className="mono wrap-anywhere">{path}</span>
        ),
    },
    {
      title: "更新时间",
      dataIndex: "updatedAt",
      width: 164,
      render: (updatedAt: number) => <span className="numeric">{formatDateTime(updatedAt)}</span>,
    },
    {
      title: "操作",
      key: "actions",
      width: 80,
      render: (_, plugin) => (
        <Button
          type="link"
          size="small"
          danger
          aria-label={`下架 ${plugin.name}`}
          onClick={() => remove(plugin)}
        >
          下架
        </Button>
      ),
    },
  ];

  return (
    <>
      <Toolbar
        actions={
          <Button type="primary" icon={<UploadOutlined />} onClick={onUpload}>
            上传本地插件
          </Button>
        }
      >
        <Input.Search
          className="toolbar__search"
          allowClear
          placeholder="搜索插件名称"
          aria-label="搜索本地插件"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <Select
          className="toolbar__select"
          allowClear
          placeholder="全部分类"
          aria-label="本地插件分类"
          value={category}
          options={categories.map((value) => ({ value, label: value }))}
          onChange={(next: string | undefined) => setCategory(next)}
        />
      </Toolbar>
      <Panel
        flush
        title={
          filtered
            ? `匹配 ${visible.length} / ${plugins.length} 个本地插件`
            : `本地发布 · ${plugins.length} 个`
        }
      >
        <Table<PluginEntry>
          rowKey="name"
          size="small"
          columns={columns}
          dataSource={visible}
          tableLayout="fixed"
          scroll={{ x: 1000 }}
          pagination={{ pageSize: 20, hideOnSinglePage: true, showSizeChanger: false }}
          locale={{
            emptyText: plugins.length ? (
              <EmptyState
                title="没有匹配的本地插件"
                action={
                  <Button
                    onClick={() => {
                      setSearch("");
                      setCategory(undefined);
                    }}
                  >
                    清除筛选
                  </Button>
                }
              />
            ) : (
              <EmptyState
                title="尚未发布本地插件。选择插件 ZIP 包并发布，客户端即可从 Hub 安装。"
                action={
                  <Button type="primary" onClick={onUpload}>
                    上传本地插件
                  </Button>
                }
              />
            ),
          }}
        />
      </Panel>
    </>
  );
}
