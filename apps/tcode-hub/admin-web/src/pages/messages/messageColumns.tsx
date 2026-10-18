import { Button, Progress, type TableColumnsType } from "antd";
import type { MessageEntry } from "../../api/types.js";
import { StatusTag } from "../../components/StatusTag.js";
import { formatDateTime } from "../../lib/format.js";

export function isActive(message: MessageEntry, now: number): boolean {
  return message.expiresAt > now;
}

export function acknowledgedPercent(message: MessageEntry): number {
  return message.recipientCount ? (message.acknowledgedCount / message.recipientCount) * 100 : 0;
}

export function messageColumns(onDetail: (id: string) => void): TableColumnsType<MessageEntry> {
  const now = Date.now();
  return [
    {
      title: "标题",
      dataIndex: "title",
      width: 200,
      render: (title: string) => <span className="wrap-anywhere">{title}</span>,
    },
    {
      title: "范围",
      key: "scope",
      width: 90,
      render: (_, message) => (message.target.kind === "all" ? "全部终端" : "指定终端"),
    },
    {
      title: "状态",
      key: "status",
      width: 96,
      render: (_, message) =>
        isActive(message, now) ? (
          <StatusTag tone="success">有效期内</StatusTag>
        ) : (
          <StatusTag tone="neutral">已过期</StatusTag>
        ),
    },
    {
      title: "创建时间",
      dataIndex: "createdAt",
      width: 164,
      render: (timestamp: number) => <span className="numeric">{formatDateTime(timestamp)}</span>,
    },
    {
      title: "有效期至",
      dataIndex: "expiresAt",
      width: 164,
      render: (timestamp: number) => <span className="numeric">{formatDateTime(timestamp)}</span>,
    },
    {
      title: "接收进度",
      key: "progress",
      width: 180,
      render: (_, message) => (
        <span className="progress-cell">
          <span className="progress-cell__bar" aria-hidden="true">
            <Progress percent={acknowledgedPercent(message)} size="small" showInfo={false} />
          </span>
          <span className="numeric">
            已确认 {message.acknowledgedCount} / {message.recipientCount}
          </span>
        </span>
      ),
    },
    {
      title: "操作",
      key: "actions",
      width: 64,
      fixed: "right",
      render: (_, message) => (
        <Button
          type="link"
          size="small"
          aria-label={`查看消息详情 ${message.title}`}
          onClick={() => onDetail(message.id)}
        >
          详情
        </Button>
      ),
    },
  ];
}
