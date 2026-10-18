import { UploadOutlined } from "../../components/icons.js";
import { Alert, App, Button, Input, Select, Table } from "antd";
import type { TableColumnsType } from "antd";
import { useMemo, useState } from "react";
import { api } from "../../api/endpoints.js";
import type { StaticFileEntry } from "../../api/types.js";
import { useConfirm } from "../../components/ConfirmProvider.js";
import { DataState, EmptyState } from "../../components/DataState.js";
import { PageHeader } from "../../components/PageHeader.js";
import { Panel } from "../../components/Panel.js";
import { RefreshButton } from "../../components/RefreshButton.js";
import { StatusTag } from "../../components/StatusTag.js";
import { RowActions, Toolbar } from "../../components/Toolbar.js";
import { useAsync } from "../../hooks/useAsync.js";
import { formatBytes, formatDateTime } from "../../lib/format.js";
import {
  UPDATE_FILE_KIND_LABELS,
  updateDirectoryChoices,
  updateFileKind,
  type UpdateFileKind,
} from "../../lib/updateChoices.js";
import { UploadUpdateDrawer } from "./UploadUpdateDrawer.js";

const KIND_OPTIONS = Object.entries(UPDATE_FILE_KIND_LABELS).map(([value, label]) => ({
  value,
  label,
}));

const downloadHref = (path: string) => `/${path.split("/").map(encodeURIComponent).join("/")}`;

export function UpdateFilesPage() {
  const { message } = App.useApp();
  const confirm = useConfirm();
  const state = useAsync(api.staticFiles);
  const overview = useAsync(api.overview);
  const [keyword, setKeyword] = useState("");
  const [kind, setKind] = useState<UpdateFileKind | undefined>();
  const [uploading, setUploading] = useState(false);

  const directories = useMemo(() => updateDirectoryChoices(state.data?.files ?? []), [state.data]);
  const existingPaths = useMemo(
    () => new Set((state.data?.files ?? []).map((file) => file.path)),
    [state.data],
  );

  const remove = (file: StaticFileEntry) =>
    confirm({
      title: "删除更新文件",
      content: `将删除“${file.path}”。若已发布的版本索引仍引用它，客户端将无法下载安装包，请先核对引用。`,
      okText: "删除文件",
      danger: true,
      onConfirm: async () => {
        await api.deleteStaticFile(file.path);
        message.success("更新文件已删除");
        state.reload();
      },
    });

  const columns: TableColumnsType<StaticFileEntry> = [
    {
      title: "文件路径",
      dataIndex: "path",
      render: (path: string) => <span className="mono wrap-anywhere">{path}</span>,
    },
    {
      title: "用途",
      key: "kind",
      width: 120,
      render: (_, file) => {
        const fileKind = updateFileKind(file.path);
        return (
          <StatusTag tone={fileKind === "metadata" ? "success" : "neutral"}>
            {UPDATE_FILE_KIND_LABELS[fileKind]}
          </StatusTag>
        );
      },
    },
    {
      title: "大小",
      dataIndex: "size",
      width: 90,
      render: (size: number) => <span className="numeric">{formatBytes(size)}</span>,
    },
    {
      title: "修改时间",
      dataIndex: "modifiedAt",
      width: 164,
      render: (modifiedAt: number) => <span className="numeric">{formatDateTime(modifiedAt)}</span>,
    },
    {
      title: "操作",
      key: "actions",
      width: 120,
      render: (_, file) => (
        <RowActions>
          <Button
            type="link"
            size="small"
            href={downloadHref(file.path)}
            download
            aria-label={`下载 ${file.path}`}
          >
            下载
          </Button>
          <Button
            type="link"
            size="small"
            danger
            aria-label={`删除 ${file.path}`}
            onClick={() => remove(file)}
          >
            删除
          </Button>
        </RowActions>
      ),
    },
  ];

  return (
    <>
      <PageHeader title="更新源">
        <RefreshButton
          loading={state.loading || overview.loading}
          onClick={() => {
            state.reload();
            overview.reload();
          }}
        />
      </PageHeader>
      <DataState state={state}>
        {({ files, truncated }) => {
          const needle = keyword.trim().toLowerCase();
          const filtered = needle !== "" || kind !== undefined;
          const visible = files.filter(
            (file) =>
              (needle === "" || file.path.toLowerCase().includes(needle)) &&
              (kind === undefined || updateFileKind(file.path) === kind),
          );
          return (
            <>
              <Toolbar
                actions={
                  <Button
                    type="primary"
                    icon={<UploadOutlined />}
                    onClick={() => setUploading(true)}
                  >
                    上传更新文件
                  </Button>
                }
              >
                <Input.Search
                  className="toolbar__search"
                  allowClear
                  placeholder="搜索文件名或目录"
                  aria-label="搜索更新文件"
                  value={keyword}
                  onChange={(event) => setKeyword(event.target.value)}
                />
                <Select
                  className="toolbar__select"
                  allowClear
                  placeholder="全部文件用途"
                  aria-label="更新文件用途筛选"
                  value={kind}
                  options={KIND_OPTIONS}
                  onChange={(next: UpdateFileKind | undefined) => setKind(next)}
                />
              </Toolbar>
              {truncated ? (
                <Alert
                  type="warning"
                  showIcon
                  title={`文件列表达到显示上限，当前展示 ${files.length} 项。`}
                />
              ) : null}
              <Panel
                flush
                title={
                  filtered
                    ? `匹配 ${visible.length} / ${files.length} 个文件`
                    : `已上传文件 · ${files.length} 个`
                }
              >
                <Table<StaticFileEntry>
                  rowKey="path"
                  size="small"
                  columns={columns}
                  dataSource={visible}
                  tableLayout="fixed"
                  scroll={{ x: 760 }}
                  pagination={{ pageSize: 20, hideOnSinglePage: true, showSizeChanger: false }}
                  locale={{
                    emptyText: files.length ? (
                      <EmptyState
                        title="没有匹配的更新文件"
                        action={
                          <Button
                            onClick={() => {
                              setKeyword("");
                              setKind(undefined);
                            }}
                          >
                            清除筛选
                          </Button>
                        }
                      />
                    ) : (
                      <EmptyState
                        title="尚未上传更新文件。上传安装包、差分文件和对应版本索引后，客户端才能自动发现更新。"
                        action={
                          <Button type="primary" onClick={() => setUploading(true)}>
                            上传更新文件
                          </Button>
                        }
                      />
                    ),
                  }}
                />
              </Panel>
            </>
          );
        }}
      </DataState>
      {uploading ? (
        <UploadUpdateDrawer
          maxUploadBytes={overview.data?.maxUploadBytes}
          directories={directories}
          existingPaths={existingPaths}
          onUploaded={state.reload}
          onClose={() => setUploading(false)}
        />
      ) : null}
    </>
  );
}
