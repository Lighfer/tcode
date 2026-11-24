import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { memo, useMemo, type CSSProperties } from "react";
import {
  TID_V4_QUEUE_ITEM,
  TID_V4_QUEUE_ITEM_DELETE,
  TID_V4_QUEUE_ITEM_EDIT,
  TID_V4_QUEUE_ITEM_EDIT_LOCK,
  TID_V4_QUEUE_ITEM_RELEASE_EDIT,
  TID_V4_QUEUE_ITEM_SEND_NOW,
  testId,
} from "@tcode/shared";
import type { QueueState } from "@tcode/shared/tcode-protocol-v4";
import { ArrowUpFromLine, GripVertical, PencilIcon, Trash2Icon } from "lucide-react";
import { ControlHintTooltip } from "@/ControlHintTooltip.js";
import { Button } from "@/components/ui/button.js";
import { cn } from "@/components/lib/utils.js";
import { useTCodeIntl } from "@/i18n/IntlProvider.js";
import { parsePromptConversationSelections } from "@/lib/conversationSelectionReference.js";
import { runUserAction } from "@/lib/userActionTelemetry.js";
import { ConversationSelectionReferenceChip } from "@/v4/composer/ConversationSelectionReferenceChip.js";
import { followupFallbackMessageKey } from "@/v4/composer/followupDelivery.js";

export type QueueItem = QueueState["items"][number];

export interface QueueRowProps {
  item: QueueItem;
  index: number;
  intl: ReturnType<typeof useTCodeIntl>["intl"];
  sortable: boolean;
  onDeleteItem?: (queueItemId: string) => void;
  onEditItem?: (queueItemId: string) => Promise<void> | void;
  editPending: boolean;
  onSendNow?: (queueItemId: string) => void;
  editLockOwner: "self" | "other" | null;
  onReleaseEditLock?: (queueItemId: string) => void;
  onFocusEditInComposer?: () => void;
}

/** 渲染排队消息面板的单条排队项，承载拖拽排序、编辑锁归属与操作按钮。 */
export const QueueRow = memo(function QueueRow({
  item,
  index,
  intl,
  sortable,
  onDeleteItem,
  onEditItem,
  onSendNow,
  editPending,
  editLockOwner,
  onReleaseEditLock,
  onFocusEditInComposer,
}: QueueRowProps) {
  const dispatchLocked = item.dispatch.state !== "queued";
  // 冻结项（composer 编辑态）在 CLI 拒绝删除、重排与立即发送；UI 同步隐藏这些入口。
  const editLocked = editLockOwner !== null;
  const rowLocked = dispatchLocked || editPending || editLocked;
  const isCompact = item.kind === "compact";
  const parsedInput = {
    ...parsePromptConversationSelections(item.text),
    ...(item.conversationQuotes ? { references: item.conversationQuotes } : {}),
  };
  const attachmentNames = item.attachments.map((attachment) =>
    attachment.sourceKind === "topic-history"
      ? intl.formatMessage(
          { id: "chat.attachments.topicHistory" },
          { count: attachment.messageCount ?? 0 },
        )
      : attachment.fileName,
  );
  const {
    attributes,
    isDragging,
    listeners,
    setActivatorNodeRef,
    setNodeRef,
    transform,
    transition,
  } = useSortable({
    disabled: !sortable || rowLocked,
    id: item.queueItemId,
  });

  const style = useMemo<CSSProperties>(
    () => ({
      transform: CSS.Transform.toString(
        transform
          ? {
              ...transform,
              // dnd-kit 排序时会按 over 节点尺寸附带 scale；
              // 队列行是固定触控目标，缩放会让拖拽中的按钮和文本短暂变形。
              scaleX: 1,
              scaleY: 1,
            }
          : null,
      ),
      transition,
      zIndex: isDragging ? 10 : undefined,
    }),
    [isDragging, transition, transform],
  );
  return (
    <li
      ref={setNodeRef}
      data-testid={testId(TID_V4_QUEUE_ITEM, item.queueItemId)}
      data-queue-item-id={item.queueItemId}
      data-index={index}
      data-kind={item.kind}
      data-dispatch-state={item.dispatch.state}
      data-edit-pending={editPending ? "true" : "false"}
      data-edit-locked={editLocked ? "true" : "false"}
      className={cn(
        "relative flex items-center gap-2 rounded-xl px-1.5 py-1 pr-1 transition-colors hover:bg-hover/30",
        isDragging ? "bg-hover/40 shadow-sm" : null,
        editPending ? "opacity-60" : null,
      )}
      style={style}
    >
      <ControlHintTooltip title={intl.formatMessage({ id: "chat.queue.drag" })}>
        <Button
          ref={setActivatorNodeRef}
          type="button"
          variant="ghost"
          size="icon-md"
          data-v4-queue-drag-handle="true"
          data-queue-item-id={item.queueItemId}
          aria-label={intl.formatMessage({ id: "chat.queue.drag" })}
          className="shrink-0 cursor-grab touch-none text-foreground-subtlest active:cursor-grabbing"
          disabled={rowLocked}
          {...attributes}
          {...listeners}
        >
          <GripVertical className="size-4" />
        </Button>
      </ControlHintTooltip>
      <span
        className={cn(
          "flex min-w-0 flex-1 items-center gap-2 truncate text-ui-base text-foreground",
          isCompact ? "font-mono" : null,
        )}
        title={parsedInput.visibleContent}
      >
        <span className="flex min-w-0 flex-col">
          <span className="truncate">{isCompact ? "/compact" : parsedInput.visibleContent}</span>
          {parsedInput.references.length ? (
            <ConversationSelectionReferenceChip references={parsedInput.references} />
          ) : null}
          {item.attachments.length > 0 ? (
            <span
              className="truncate text-ui-sm text-foreground-subtle"
              title={attachmentNames.join(", ")}
            >
              {attachmentNames.join(", ")}
            </span>
          ) : null}
          {item.delivery.fallbackReasonCode ? (
            <span
              data-followup-fallback={item.delivery.fallbackReasonCode}
              className="truncate text-ui-caption text-foreground-subtle"
              title={intl.formatMessage({
                id: followupFallbackMessageKey(item.delivery.fallbackReasonCode),
              })}
            >
              {intl.formatMessage({
                id: followupFallbackMessageKey(item.delivery.fallbackReasonCode),
              })}
            </span>
          ) : null}
        </span>
      </span>
      {editLockOwner === "self" ? (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          data-testid={testId(TID_V4_QUEUE_ITEM_EDIT_LOCK, item.queueItemId)}
          data-edit-lock-owner="self"
          className="shrink-0 text-ui-sm text-foreground-subtle"
          onClick={onFocusEditInComposer}
        >
          <PencilIcon className="size-3.5" />
          {intl.formatMessage({ id: "chat.composerEdit.inComposerHint" })}
        </Button>
      ) : null}
      {editLockOwner === "other" ? (
        <>
          <span
            data-testid={testId(TID_V4_QUEUE_ITEM_EDIT_LOCK, item.queueItemId)}
            data-edit-lock-owner="other"
            className="shrink-0 truncate text-ui-sm text-foreground-subtle"
          >
            {intl.formatMessage({ id: "chat.queue.editLockedByOther" })}
          </span>
          {onReleaseEditLock ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              data-testid={testId(TID_V4_QUEUE_ITEM_RELEASE_EDIT, item.queueItemId)}
              className="shrink-0 text-foreground-subtle hover:text-foreground"
              onClick={() => onReleaseEditLock(item.queueItemId)}
            >
              {intl.formatMessage({ id: "chat.queue.releaseEdit" })}
            </Button>
          ) : null}
        </>
      ) : null}
      {onSendNow && !editLocked ? (
        <Button
          type="button"
          variant="secondary"
          size="default"
          data-icon="inline-start"
          data-testid={testId(TID_V4_QUEUE_ITEM_SEND_NOW, item.queueItemId)}
          data-queue-item-id={item.queueItemId}
          disabled={rowLocked}
          onClick={() =>
            runUserAction({
              input: {
                featureId: "conversation.queue.item",
                action: "send_now",
                trigger: "button",
              },
              operation: () => onSendNow(item.queueItemId),
              completed: { resultSource: "optimistic_projection" },
              failureStage: "queue_send_now",
            })
          }
        >
          <ArrowUpFromLine className="size-3.5" />
          {intl.formatMessage({ id: isCompact ? "chat.queue.runNow" : "chat.queue.sendNow" })}
        </Button>
      ) : null}
      {onEditItem && !isCompact && !editLocked ? (
        <ControlHintTooltip title={intl.formatMessage({ id: "chat.queue.edit" })}>
          <Button
            type="button"
            variant="ghost"
            size="icon-md"
            data-testid={testId(TID_V4_QUEUE_ITEM_EDIT, item.queueItemId)}
            data-queue-item-id={item.queueItemId}
            aria-label={intl.formatMessage({ id: "chat.queue.edit" })}
            disabled={rowLocked}
            onClick={() => void onEditItem(item.queueItemId)}
          >
            <PencilIcon className="size-4" />
          </Button>
        </ControlHintTooltip>
      ) : null}
      {onDeleteItem && !editLocked ? (
        <ControlHintTooltip title={intl.formatMessage({ id: "chat.queue.remove" })}>
          <Button
            type="button"
            variant="ghost"
            size="icon-md"
            data-testid={testId(TID_V4_QUEUE_ITEM_DELETE, item.queueItemId)}
            data-queue-item-id={item.queueItemId}
            aria-label={intl.formatMessage({ id: "chat.queue.remove" })}
            disabled={rowLocked}
            onClick={() => onDeleteItem(item.queueItemId)}
          >
            <Trash2Icon className="size-4" />
          </Button>
        </ControlHintTooltip>
      ) : null}
    </li>
  );
});
