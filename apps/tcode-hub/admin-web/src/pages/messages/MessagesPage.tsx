import { PlusOutlined } from "../../components/icons.js";
import { Button, Segmented, Table } from "antd";
import { useEffect, useState } from "react";
import { api } from "../../api/endpoints.js";
import { DataState, EmptyState } from "../../components/DataState.js";
import { PageHeader } from "../../components/PageHeader.js";
import { Panel } from "../../components/Panel.js";
import { RefreshButton } from "../../components/RefreshButton.js";
import { Toolbar } from "../../components/Toolbar.js";
import { useAsync } from "../../hooks/useAsync.js";
import { useAutoRefresh } from "../../hooks/useAutoRefresh.js";
import { MessageComposerDrawer } from "./MessageComposerDrawer.js";
import { MessageDetailDrawer } from "./MessageDetailDrawer.js";
import { isActive, messageColumns } from "./messageColumns.js";

const REFRESH_INTERVAL_MS = 10_000;
const NO_SEED: readonly string[] = [];
const HISTORY_LIMIT_NOTE =
  "仅显示最近 200 条消息，每 10 秒自动刷新接收进度。终端先保存消息再确认接收，离线终端在有效期内重连后补收。";

type StatusFilter = "all" | "active" | "expired";

const STATUS_OPTIONS: { value: StatusFilter; label: string }[] = [
  { value: "all", label: "全部" },
  { value: "active", label: "有效期内" },
  { value: "expired", label: "已过期" },
];

async function loadMessagesPage() {
  const [terminals, messages] = await Promise.all([api.terminals(), api.messages()]);
  return { terminals: terminals.terminals, messages: messages.messages };
}

interface MessagesPageProps {
  /** 从终端页带来的一次性收件人初值；非 null 时打开新建抽屉。 */
  composeSeed: readonly string[] | null;
  onSeedConsumed: () => void;
}

export function MessagesPage({ composeSeed, onSeedConsumed }: MessagesPageProps) {
  const state = useAsync(loadMessagesPage);
  const [status, setStatus] = useState<StatusFilter>("all");
  // 一次性初值只在页面创建时读取，只用于随之打开的那一次抽屉；之后从按钮打开都以空白草稿开始，
  // 刷新页面不会恢复这份临时选择。
  const [seed, setSeed] = useState<readonly string[]>(() => composeSeed ?? []);
  const [composeOpen, setComposeOpen] = useState(composeSeed !== null);
  const openComposer = () => {
    setSeed(NO_SEED);
    setComposeOpen(true);
  };
  const [detail, setDetail] = useState<{ id: string; open: boolean } | null>(null);
  useEffect(() => {
    if (composeSeed !== null) onSeedConsumed();
  }, []);
  useAutoRefresh(state.reload, REFRESH_INTERVAL_MS, state.loading);

  return (
    <>
      <PageHeader title="消息推送">
        <RefreshButton loading={state.loading} onClick={state.reload} />
        <Button type="primary" icon={<PlusOutlined />} onClick={openComposer}>
          新建消息
        </Button>
      </PageHeader>
      <DataState state={state}>
        {({ terminals, messages }) => {
          const now = Date.now();
          const visible = messages.filter(
            (message) => status === "all" || isActive(message, now) === (status === "active"),
          );
          return (
            <>
              <Toolbar>
                <Segmented
                  aria-label="消息有效期筛选"
                  options={STATUS_OPTIONS}
                  value={status}
                  onChange={setStatus}
                />
              </Toolbar>
              <Panel flush footer={HISTORY_LIMIT_NOTE}>
                <Table
                  rowKey="id"
                  size="small"
                  columns={messageColumns((id) => setDetail({ id, open: true }))}
                  dataSource={visible}
                  tableLayout="fixed"
                  scroll={{ x: 958 }}
                  pagination={{ pageSize: 20, hideOnSinglePage: true, showSizeChanger: false }}
                  locale={{
                    emptyText: messages.length ? (
                      <EmptyState
                        title="当前筛选下没有消息"
                        action={<Button onClick={() => setStatus("all")}>清除筛选</Button>}
                      />
                    ) : (
                      <EmptyState
                        title="尚未发送消息"
                        action={
                          <Button type="primary" onClick={openComposer}>
                            新建消息
                          </Button>
                        }
                      />
                    ),
                  }}
                />
              </Panel>
              <MessageComposerDrawer
                open={composeOpen}
                terminals={terminals}
                seed={seed}
                onClose={() => setComposeOpen(false)}
                onSent={state.reload}
              />
              <MessageDetailDrawer
                open={detail?.open ?? false}
                message={messages.find((message) => message.id === detail?.id)}
                terminals={terminals}
                onClose={() =>
                  setDetail((current) => (current ? { ...current, open: false } : null))
                }
              />
            </>
          );
        }}
      </DataState>
    </>
  );
}
