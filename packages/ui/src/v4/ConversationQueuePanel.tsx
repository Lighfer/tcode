import {
  closestCenter,
  DndContext,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  type Modifier,
} from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { memo, useCallback, useMemo, useState } from "react";
import { TID_V4_QUEUE, TID_V4_QUEUE_PAUSED_BANNER, TID_V4_QUEUE_RESUME } from "@tcode/shared";
import type { QueueState } from "@tcode/shared/tcode-protocol-v4";
import { Button } from "@/components/ui/button.js";
import { cn } from "@/components/lib/utils.js";
import { useTCodeIntl } from "@/i18n/IntlProvider.js";
import { runUserActionAsync } from "@/lib/userActionTelemetry.js";
import { QueueRow, type QueueItem } from "@/v4/ConversationQueueRow.js";

export interface ConversationQueuePanelProps {
  queue: QueueState;
  /** 删除队列项（deleteQueueItem command）。 */
  onDeleteItem?: (queueItemId: string) => void;
  /** 在底部 composer 编辑该项：先冻结（lockQueueItemEdit），accepted 后进入编辑态。 */
  onEditItem?: (queueItemId: string) => Promise<void> | void;
  /** 正在等待 lock ACK 的目标项；仅锁该 row。 */
  pendingEditQueueItemId?: string | null;
  /** 本窗口编辑器 id：区分冻结锁属于本端（「正在下方编辑」）还是其他窗口/设备。 */
  editorId?: string;
  /** 本端编辑态正在编辑的队列项（无编辑态为 null）；「本端锁」只属于这一项。 */
  activeEditQueueItemId?: string | null;
  /** 本端编辑态的锁是否已在投影中确认。 */
  activeEditLockConfirmed?: boolean;
  /** 其他窗口或设备持有锁时手动「解除」（发起端离线后不靠超时释放）。 */
  onReleaseEditLock?: (queueItemId: string) => void;
  /** 点击本端的「正在下方编辑」占位：只聚焦输入框。 */
  onFocusEditInComposer?: () => void;
  /** 立即发送队列项（sendQueuedNow command，stop 当前 + 消费该项）。 */
  onSendNow?: (queueItemId: string) => void;
  /** 拖拽排序项（reorderQueueItem，移动到锚点前；null=队尾）。 */
  onMoveItem?: (queueItemId: string, beforeQueueItemId: string | null) => void;
  /** 暂停队列恢复：CLI setAutoDrain(true)，idle 立即消费、busy 仅武装。 */
  onResume?: () => Promise<void> | void;
}

/**
 * 编辑锁归属（docs/ui/composer-edit-mode.md「锁的释放」）：本端锁 = editorId 相同且本地编辑态正在编辑该项。
 * Bug 根因：
 * - lock ACK 可能早于 editLock 投影；只看投影时，该行会先回到普通行再变成占位。投影确认前以本端编辑态为准。
 * - 曾只按 editorId 判定本端，刷新后遗留锁的自动释放失败时，该行只有聚焦按钮、没有「解除」，队首一直冻结。
 *   没有本地编辑态的锁一律按其他端显示，带「解除」入口。
 */
function resolveEditLockOwner(
  item: QueueItem,
  editorId: string | undefined,
  activeEditQueueItemId: string | null,
  activeEditLockConfirmed: boolean,
): "self" | "other" | null {
  const editingHere = activeEditQueueItemId === item.queueItemId;
  if (!item.editLock) return editingHere && !activeEditLockConfirmed ? "self" : null;
  return editingHere && item.editLock.editorId === editorId ? "self" : "other";
}

interface V4QueueReorderAnchor {
  beforeQueueItemId: string | null;
  queueItemId: string;
}

function resolveV4QueueReorderAnchor(
  items: readonly QueueItem[],
  activeQueueItemId: string,
  overQueueItemId: string,
): V4QueueReorderAnchor | null {
  if (activeQueueItemId === overQueueItemId) {
    return null;
  }

  const fromIndex = items.findIndex((item) => item.queueItemId === activeQueueItemId);
  const overIndex = items.findIndex((item) => item.queueItemId === overQueueItemId);
  if (fromIndex < 0 || overIndex < 0) {
    return null;
  }

  if (fromIndex < overIndex) {
    const itemsAfterRemoval = items.filter((item) => item.queueItemId !== activeQueueItemId);
    const overIndexAfterRemoval = itemsAfterRemoval.findIndex(
      (item) => item.queueItemId === overQueueItemId,
    );
    const nextItem = itemsAfterRemoval[overIndexAfterRemoval + 1];
    return {
      beforeQueueItemId: nextItem?.queueItemId ?? null,
      queueItemId: activeQueueItemId,
    };
  }

  return {
    beforeQueueItemId: overQueueItemId,
    queueItemId: activeQueueItemId,
  };
}

const restrictQueueDragToPanel: Modifier = ({ transform, draggingNodeRect, containerNodeRect }) => {
  if (!draggingNodeRect || !containerNodeRect) {
    return {
      ...transform,
      x: 0,
      scaleX: 1,
      scaleY: 1,
    };
  }

  const minY = containerNodeRect.top - draggingNodeRect.top;
  const maxY = containerNodeRect.bottom - draggingNodeRect.bottom;
  return {
    ...transform,
    x: 0,
    y: Math.min(Math.max(transform.y, minY), maxY),
    scaleX: 1,
    scaleY: 1,
  };
};

/**
 * 竖切 queue 面板：渲染 projection.queue.items + 单项删除入口。
 * queue 在运行中的 turn 期间存在（sendText 排队），是 CLI 投影权威态（非 renderer-local）。
 */
function ConversationQueuePanelImpl({
  queue,
  onDeleteItem,
  onEditItem,
  pendingEditQueueItemId = null,
  editorId,
  activeEditQueueItemId = null,
  activeEditLockConfirmed = false,
  onReleaseEditLock,
  onFocusEditInComposer,
  onSendNow,
  onMoveItem,
  onResume,
}: ConversationQueuePanelProps) {
  const { intl } = useTCodeIntl();
  const [resumePending, setResumePending] = useState(false);
  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 6 },
    }),
  );
  const itemIds = useMemo(() => queue.items.map((item) => item.queueItemId), [queue.items]);
  const handleDragEnd = useCallback(
    (event: DragEndEvent) => {
      const overId = event.over?.id;
      if (!overId) return;
      const anchor = resolveV4QueueReorderAnchor(
        queue.items,
        String(event.active.id),
        String(overId),
      );
      if (!anchor) return;
      onMoveItem?.(anchor.queueItemId, anchor.beforeQueueItemId);
    },
    [onMoveItem, queue.items],
  );
  const handleResume = useCallback(async () => {
    if (!onResume || resumePending) return;
    setResumePending(true);
    try {
      await runUserActionAsync({
        input: { featureId: "conversation.queue.policy", action: "resume", trigger: "button" },
        operation: () => Promise.resolve(onResume()),
        completed: { resultSource: "authority_ack" },
        failureStage: "queue_resume",
      });
    } finally {
      setResumePending(false);
    }
  }, [onResume, resumePending]);

  if (queue.items.length === 0) return null;
  // 补回 v4 视觉迁移时漏掉的旧队列面板 blur 层，让列表保持贴合 composer 的磨砂背景。
  return (
    <div
      data-testid={TID_V4_QUEUE}
      data-queue-count={queue.items.length}
      data-queue-auto-drain={queue.autoDrain ? "true" : "false"}
      className={cn(
        "relative z-0 w-full overflow-hidden rounded-t-2xl border-[0.5px] border-border bg-surface p-1 backdrop-blur-md",
        "-mb-7 pb-7",
      )}
    >
      {!queue.autoDrain ? (
        <div
          data-testid={TID_V4_QUEUE_PAUSED_BANNER}
          className="mb-1 flex min-h-10 items-center gap-3 rounded-xl border border-border/70 bg-surface-raised px-3 py-2 text-ui-base text-foreground"
        >
          <span className="min-w-0 flex-1">
            {intl.formatMessage({
              id:
                queue.pauseReason === "stopped"
                  ? "chat.queue.paused.stopped"
                  : queue.pauseReason === "error"
                    ? "chat.queue.paused.error"
                    : "chat.queue.paused.generic",
            })}
          </span>
          {onResume ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              data-testid={TID_V4_QUEUE_RESUME}
              aria-label={intl.formatMessage({ id: "chat.queue.resume.description" })}
              disabled={resumePending}
              className="shrink-0 text-foreground-subtle hover:text-foreground"
              onClick={() => void handleResume()}
            >
              {intl.formatMessage({ id: "chat.queue.resume" })}
            </Button>
          ) : null}
        </div>
      ) : null}
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        modifiers={[restrictQueueDragToPanel]}
        onDragEnd={handleDragEnd}
      >
        <SortableContext items={itemIds} strategy={verticalListSortingStrategy}>
          <ul className="space-y-0.5">
            {queue.items.map((item, index) => (
              <QueueRow
                key={item.queueItemId}
                item={item}
                index={index}
                intl={intl}
                sortable={Boolean(onMoveItem)}
                onDeleteItem={onDeleteItem}
                onEditItem={onEditItem}
                onSendNow={onSendNow}
                editPending={pendingEditQueueItemId === item.queueItemId}
                editLockOwner={resolveEditLockOwner(
                  item,
                  editorId,
                  activeEditQueueItemId,
                  activeEditLockConfirmed,
                )}
                onReleaseEditLock={onReleaseEditLock}
                onFocusEditInComposer={onFocusEditInComposer}
              />
            ))}
          </ul>
        </SortableContext>
      </DndContext>
    </div>
  );
}

export const ConversationQueuePanel = memo(ConversationQueuePanelImpl);
