import { Alert, App, Form, Input, Segmented } from "antd";
import { useMemo, useRef, useState } from "react";
import { api } from "../../api/endpoints.js";
import type { TerminalEntry } from "../../api/types.js";
import { useConfirm } from "../../components/ConfirmProvider.js";
import { Field } from "../../components/Field.js";
import { FormDrawer } from "../../components/FormDrawer.js";
import { formatDateTime } from "../../lib/format.js";
import {
  MESSAGE_ISSUE_TEXT,
  prepareMessage,
  registeredRecipients,
  type MessageAttempt,
  type MessageDraft,
  type MessageIssue,
} from "../../lib/messageForm.js";
import { RecipientPicker } from "./RecipientPicker.js";

const EMPTY_DRAFT: MessageDraft = {
  title: "",
  body: "",
  scope: "selected",
  selectedIds: [],
  lifetimeHours: 24,
};

const SCOPE_OPTIONS = [
  { value: "selected", label: "指定终端" },
  { value: "all", label: "全部终端" },
];

const LIFETIME_OPTIONS = [
  { value: 1, label: "1 小时" },
  { value: 24, label: "1 天" },
  { value: 168, label: "7 天" },
  { value: 720, label: "30 天" },
];

function MessagePreview({ attempt }: { attempt: MessageAttempt }) {
  return (
    <div className="message-preview">
      <p>收件终端：{attempt.recipientCount} 台</p>
      <p className="muted">有效期至：{formatDateTime(attempt.command.expiresAt)}</p>
      <div className="message-preview__card">
        <p className="message-preview__title">{attempt.command.title}</p>
        <p className="message-text">{attempt.command.body}</p>
      </div>
      <p className="muted">
        离线终端在有效期内恢复连接后补收。接收确认表示客户端已接收，不表示用户已阅读。
      </p>
    </div>
  );
}

interface MessageComposerDrawerProps {
  open: boolean;
  terminals: readonly TerminalEntry[];
  /** 从终端页带来的一次性收件人初值，只在抽屉打开时读取。 */
  seed: readonly string[];
  onClose: () => void;
  onSent: () => void;
}

type MessageComposerFormProps = Omit<MessageComposerDrawerProps, "open">;

/**
 * 新建消息表单。草稿只保存在这里并随抽屉关闭一起丢弃，轮询刷新终端列表不会重建表单；
 * 同一次打开期间，同一份草稿反复预览与重试复用同一个请求，成功发布的事实由 Hub 持有。
 */
function MessageComposerForm({ terminals, seed, onClose, onSent }: MessageComposerFormProps) {
  const confirm = useConfirm();
  const { message } = App.useApp();
  const [draft, setDraft] = useState<MessageDraft>(() => ({
    ...EMPTY_DRAFT,
    selectedIds: [...seed],
  }));
  const [issue, setIssue] = useState<MessageIssue | null>(null);
  const previous = useRef<MessageAttempt | null>(null);
  const terminalIds = useMemo(() => terminals.map((terminal) => terminal.id), [terminals]);
  // 已被清理的终端不再计入已选，也不会发送；选择器据此显示数量与被忽略的台数。
  const recipients = useMemo(
    () => registeredRecipients(draft.selectedIds, terminalIds),
    [draft.selectedIds, terminalIds],
  );
  const ignoredCount = new Set(draft.selectedIds).size - recipients.length;
  const errorOf = (field: MessageIssue) => (issue === field ? MESSAGE_ISSUE_TEXT[field] : null);

  const set = <K extends keyof MessageDraft>(key: K, value: MessageDraft[K]) => {
    setDraft((current) => ({ ...current, [key]: value }));
    setIssue(null);
  };

  const submit = () => {
    const prepared = prepareMessage(draft, terminalIds, Date.now(), previous.current);
    if (!prepared.ok) {
      setIssue(prepared.issue);
      return;
    }
    const { attempt } = prepared;
    previous.current = attempt;
    confirm({
      title: "确认发送内容",
      okText: "确认发送",
      content: <MessagePreview attempt={attempt} />,
      onConfirm: async () => {
        const result = await api.publishMessage(attempt.command);
        message.success(`消息已发布，收件终端 ${result.message.recipientCount} 台`);
        onSent();
      },
      afterConfirmed: onClose,
    });
  };

  return (
    <FormDrawer
      open
      title="新建消息"
      size={640}
      submitText="预览并发送"
      submitDisabled={terminals.length === 0}
      onSubmit={submit}
      onClose={onClose}
    >
      <Form.Item label="发送范围">
        <Segmented
          aria-label="发送范围"
          options={SCOPE_OPTIONS}
          value={draft.scope}
          onChange={(scope) => set("scope", scope as MessageDraft["scope"])}
        />
      </Form.Item>
      <Field label="消息有效期" error={errorOf("lifetime")}>
        {(id, aria) => (
          <Segmented
            id={id}
            {...aria}
            aria-label="消息有效期"
            options={LIFETIME_OPTIONS}
            value={draft.lifetimeHours}
            onChange={(hours) => set("lifetimeHours", Number(hours))}
          />
        )}
      </Field>
      {draft.scope === "selected" ? (
        <Field label="收件终端" required error={errorOf("recipients")}>
          {(id, aria) => (
            <RecipientPicker
              id={id}
              aria={aria}
              terminals={terminals}
              selectedIds={recipients}
              ignoredCount={ignoredCount}
              onChange={(ids) => set("selectedIds", ids)}
            />
          )}
        </Field>
      ) : (
        <Alert
          className="message-scope-note"
          type="info"
          showIcon
          title={`将发送给当前登记的 ${terminals.length} 台终端，包括离线终端；之后新登记的终端不会接收这条消息。`}
        />
      )}
      <Field label="标题" id="message-title" required error={errorOf("title")}>
        {(id, aria) => (
          <Input
            id={id}
            {...aria}
            maxLength={120}
            showCount
            value={draft.title}
            onChange={(event) => set("title", event.target.value)}
          />
        )}
      </Field>
      <Field
        label="正文"
        id="message-body"
        required
        extra="按纯文本显示，不执行脚本、命令或链接。"
        error={errorOf("body")}
      >
        {(id, aria) => (
          <Input.TextArea
            id={id}
            {...aria}
            rows={6}
            maxLength={4000}
            showCount
            value={draft.body}
            onChange={(event) => set("body", event.target.value)}
          />
        )}
      </Field>
    </FormDrawer>
  );
}

/** 新建消息抽屉：每次打开都以空白草稿开始，关闭即丢弃，与其他抽屉一致。 */
export function MessageComposerDrawer({ open, ...form }: MessageComposerDrawerProps) {
  return open ? <MessageComposerForm {...form} /> : null;
}
