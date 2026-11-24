import { ClearOutlined } from "../../components/icons.js";
import { App, Button, Input, Select, Table, Tag } from "antd";
import type { TableColumnsType } from "antd";
import { useState } from "react";
import { api } from "../../api/endpoints.js";
import type { ShareAccessMode, ShareEntry } from "../../api/types.js";
import { useConfirm } from "../../components/ConfirmProvider.js";
import { DataState, EmptyState } from "../../components/DataState.js";
import { IdText } from "../../components/IdText.js";
import { PageHeader } from "../../components/PageHeader.js";
import { Panel } from "../../components/Panel.js";
import { RefreshButton } from "../../components/RefreshButton.js";
import { StatusTag } from "../../components/StatusTag.js";
import { RowActions, Toolbar } from "../../components/Toolbar.js";
import { useAsync } from "../../hooks/useAsync.js";
import { formatDateTime } from "../../lib/format.js";
import { resolveShareLifecycleStatus } from "../../lib/shareStatus.js";
import { PublisherCell, PublisherHeader } from "./PublisherCell.js";

const MODE_LABELS: Readonly<Record<ShareAccessMode, string>> = {
  private: "仅自己访问",
  public_readonly: "公开只读",
  public_importable: "公开可导入",
};
const MODE_OPTIONS = Object.entries(MODE_LABELS).map(([value, label]) => ({ value, label }));
const STATUS_OPTIONS = [
  { value: "active", label: "有效期内" },
  { value: "revoked", label: "已撤销" },
  { value: "expired", label: "已过期" },
];

export function SharesPage() {
  const { message } = App.useApp();
  const confirm = useConfirm();
  const state = useAsync(api.shares);
  const [keyword, setKeyword] = useState("");
  const [status, setStatus] = useState<string | undefined>();
  const [mode, setMode] = useState<string | undefined>();

  const purgeExpired = () =>
    confirm({
      title: "清理过期分享",
      content: "将删除过期分享及其附件，释放存储空间；未过期的分享保留。",
      okText: "清理过期分享",
      danger: true,
      onConfirm: async () => {
        const result = await api.purgeShares();
        if (result.purged > 0) message.success(`已清理 ${result.purged} 项过期分享`);
        else message.info("没有需要清理的过期分享");
        state.reload();
      },
    });

  const revoke = (share: ShareEntry) => {
    const alreadyRevoked = share.revokedAt !== null;
    confirm({
      title: alreadyRevoked ? "删除已撤销分享" : "撤销会话分享",
      content: alreadyRevoked
        ? `将永久删除“${share.title}”的分享记录与附件，之后设备端无法再恢复。`
        : `“${share.title}”的分享链接将失效，已导入到客户端的会话副本仍保留。`,
      okText: alreadyRevoked ? "删除分享" : "撤销分享",
      danger: true,
      onConfirm: async () => {
        await api.revokeShare(share.code);
        message.success(alreadyRevoked ? "分享已删除" : "分享已撤销");
        state.reload();
      },
    });
  };

  const columns = (now: number): TableColumnsType<ShareEntry> => [
    {
      title: "标题",
      dataIndex: "title",
      render: (title: string) => <span className="wrap-anywhere">{title}</span>,
    },
    {
      title: "访问方式",
      dataIndex: "accessMode",
      width: 100,
      render: (accessMode: ShareAccessMode) => (
        <Tag variant="filled">{MODE_LABELS[accessMode]}</Tag>
      ),
    },
    {
      title: "附件",
      dataIndex: "uploadedArtifacts",
      width: 70,
      render: (count: number) => <span className="numeric">{count} 个</span>,
    },
    {
      title: "有效期",
      key: "status",
      width: 100,
      render: (_, share) => {
        const lifecycle = resolveShareLifecycleStatus(share, now);
        if (lifecycle === "active") return <StatusTag tone="success">有效期内</StatusTag>;
        if (lifecycle === "revoked") return <StatusTag tone="warning">已撤销</StatusTag>;
        return <StatusTag tone="neutral">已过期</StatusTag>;
      },
    },
    {
      title: "创建时间",
      dataIndex: "createdAt",
      width: 164,
      render: (createdAt: number) => <span className="numeric">{formatDateTime(createdAt)}</span>,
    },
    {
      title: "到期时间",
      dataIndex: "expiresAt",
      width: 164,
      render: (expiresAt: number) => <span className="numeric">{formatDateTime(expiresAt)}</span>,
    },
    {
      title: "分享码",
      dataIndex: "code",
      width: 200,
      render: (code: string) => <IdText value={code} label="分享码" />,
    },
    {
      title: <PublisherHeader />,
      key: "publisher",
      width: 100,
      render: (_, share) => (
        <PublisherCell ownerPrefix={share.ownerPrefix} publisherIp={share.publisherIp} />
      ),
    },
    {
      title: "操作",
      key: "actions",
      width: 130,
      render: (_, share) => (
        <RowActions>
          <Button
            type="link"
            size="small"
            href={`/cn/share/${encodeURIComponent(share.code)}`}
            target="_blank"
            rel="noreferrer"
            aria-label={`查看分享 ${share.title}`}
          >
            查看分享
          </Button>
          <Button
            type="link"
            size="small"
            danger
            aria-label={`${share.revokedAt !== null ? "删除" : "撤销"} ${share.title}`}
            onClick={() => revoke(share)}
          >
            {share.revokedAt !== null ? "删除" : "撤销"}
          </Button>
        </RowActions>
      ),
    },
  ];

  return (
    <>
      <PageHeader title="会话分享">
        <RefreshButton loading={state.loading} onClick={state.reload} />
        <Button icon={<ClearOutlined />} onClick={purgeExpired}>
          清理过期分享
        </Button>
      </PageHeader>
      <DataState state={state}>
        {({ shares }) => {
          const now = Date.now();
          const needle = keyword.trim().toLowerCase();
          const filtered = needle !== "" || status !== undefined || mode !== undefined;
          const visible = shares.filter(
            (share) =>
              (mode === undefined || share.accessMode === mode) &&
              (status === undefined || resolveShareLifecycleStatus(share, now) === status) &&
              (needle === "" ||
                [share.title, share.code].some((value) => value.toLowerCase().includes(needle))),
          );
          return (
            <>
              <Toolbar>
                <Input.Search
                  className="toolbar__search"
                  allowClear
                  placeholder="搜索标题或分享码"
                  aria-label="搜索会话分享"
                  value={keyword}
                  onChange={(event) => setKeyword(event.target.value)}
                />
                <Select
                  className="toolbar__select"
                  allowClear
                  placeholder="全部有效期"
                  aria-label="分享有效期筛选"
                  value={status}
                  options={STATUS_OPTIONS}
                  onChange={(next: string | undefined) => setStatus(next)}
                />
                <Select
                  className="toolbar__select"
                  allowClear
                  placeholder="全部访问方式"
                  aria-label="分享访问方式筛选"
                  value={mode}
                  options={MODE_OPTIONS}
                  onChange={(next: string | undefined) => setMode(next)}
                />
              </Toolbar>
              <Panel
                flush
                title={
                  filtered
                    ? `匹配 ${visible.length} / ${shares.length} 项分享`
                    : `共 ${shares.length} 项分享`
                }
              >
                <Table<ShareEntry>
                  rowKey="code"
                  size="small"
                  columns={columns(now)}
                  dataSource={visible}
                  tableLayout="fixed"
                  scroll={{ x: 1160 }}
                  pagination={{ pageSize: 20, hideOnSinglePage: true, showSizeChanger: false }}
                  locale={{
                    emptyText: shares.length ? (
                      <EmptyState
                        title="没有匹配的分享"
                        action={
                          <Button
                            onClick={() => {
                              setKeyword("");
                              setStatus(undefined);
                              setMode(undefined);
                            }}
                          >
                            清除筛选
                          </Button>
                        }
                      />
                    ) : (
                      <EmptyState title="尚无会话分享。在 TCode 中分享会话后，可在这里管理链接与附件。" />
                    ),
                  }}
                />
              </Panel>
            </>
          );
        }}
      </DataState>
    </>
  );
}
