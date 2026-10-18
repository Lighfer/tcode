import { Progress } from "antd";
import type { MessageEntry, TerminalEntry } from "../../api/types.js";
import { FormDrawer } from "../../components/FormDrawer.js";
import { IdText } from "../../components/IdText.js";
import { KeyValueList } from "../../components/KeyValueList.js";
import { StatusTag } from "../../components/StatusTag.js";
import { TerminalIp } from "../../components/TerminalIp.js";
import { formatDateTime } from "../../lib/format.js";
import { acknowledgedPercent, isActive } from "./messageColumns.js";

interface MessageDetailDrawerProps {
  open: boolean;
  message: MessageEntry | undefined;
  terminals: readonly TerminalEntry[];
  onClose: () => void;
}

/** 消息详情：完整正文与接收情况；数据来自轮询结果，刷新时只更新数值，不重建抽屉。 */
export function MessageDetailDrawer({
  open,
  message,
  terminals,
  onClose,
}: MessageDetailDrawerProps) {
  const terminalById = new Map(terminals.map((terminal) => [terminal.id, terminal]));
  return (
    <FormDrawer open={open && message !== undefined} title="消息详情" readOnly onClose={onClose}>
      {message ? (
        <div className="message-detail">
          <KeyValueList
            items={[
              {
                key: "status",
                label: "状态",
                value: isActive(message, Date.now()) ? (
                  <StatusTag tone="success">有效期内</StatusTag>
                ) : (
                  <StatusTag tone="neutral">已过期</StatusTag>
                ),
              },
              { key: "created", label: "创建时间", value: formatDateTime(message.createdAt) },
              { key: "expires", label: "有效期至", value: formatDateTime(message.expiresAt) },
            ]}
          />
          <section className="message-detail__section">
            <h2 className="message-detail__heading">接收进度</h2>
            <Progress
              aria-label="终端接收进度"
              percent={acknowledgedPercent(message)}
              size="small"
              showInfo={false}
            />
            <p className="muted numeric">
              已确认 {message.acknowledgedCount} / {message.recipientCount}{" "}
              台终端。确认表示终端已收到，不表示用户已阅读。
            </p>
          </section>
          <section className="message-detail__section">
            <h2 className="message-detail__heading">标题</h2>
            <p className="message-text">{message.title}</p>
          </section>
          <section className="message-detail__section">
            <h2 className="message-detail__heading">正文</h2>
            <p className="message-text">{message.body}</p>
          </section>
          <section className="message-detail__section">
            <h2 className="message-detail__heading">收件终端</h2>
            {message.target.kind === "all" ? (
              <p>发送时的所有已登记终端，共 {message.recipientCount} 台。</p>
            ) : (
              <ul className="recipient-list">
                {message.target.clientIds.map((id) => (
                  <li key={id}>
                    <TerminalIp ip={terminalById.get(id)?.ipAddress ?? null} />
                    <IdText value={id} label="安装标识" maxLength={13} />
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      ) : null}
    </FormDrawer>
  );
}
