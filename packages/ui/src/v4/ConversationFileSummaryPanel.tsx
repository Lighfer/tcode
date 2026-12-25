/* oxlint-disable eslint(max-lines) -- 时间线摘要与状态胶囊共用同一份明细读取、过滤和身份透传边界，拆分会复制请求生命周期。 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronRightIcon, LoaderCircle, Undo2Icon } from "lucide-react";
import type {
  CommandAck,
  ConversationRowTarget,
  TurnHeaderRow,
  V4ConversationFileChangesResult,
  V4ConversationFileRewindPreviewResult,
} from "@tcode/shared/tcode-protocol-v4";
import { TID_V4_FILE_SUMMARY_UNDO_LOCKED } from "@tcode/shared";
import { ScrollFadeViewport } from "@/components/ui/scroll-fade-viewport.js";
import { Button } from "@/components/ui/button.js";
import { cn } from "@/components/lib/utils.js";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible.js";
import { useTCodeIntl } from "@/i18n/IntlProvider.js";
import { logger } from "@/logger.js";
import { collectGenUiSourcePaths, matchesGenUiSourcePath } from "@/gen-ui/contract.js";
import { FileDisplayInline } from "@/lib/fileDisplay.js";
import { toWorkspaceRelativePath } from "@/lib/taskChangeSummary.js";
import {
  buildConversationTurnReviewSource,
  formatConversationFilePatch,
} from "@/messageChangeSummaryPreview.js";
import {
  ConversationFileRewindDialog,
  FileRewindLockedHint,
} from "@/v4/ConversationFileRewindDialog.js";
import { ConversationFileSummaryRow } from "@/v4/ConversationFileSummaryRow.js";
import type {
  ConversationFileChangesRequestOptions,
  ConversationRowRenderContext,
} from "@/v4/conversationRowContext.js";

type FileChangeItem = V4ConversationFileChangesResult["items"][number];

interface ConversationFileSummaryPanelProps {
  header: TurnHeaderRow;
  context: ConversationRowRenderContext;
  assistantText?: string;
  variant?: "timeline" | "capsule";
}

function openDiff(
  item: FileChangeItem,
  context: Pick<
    ConversationRowRenderContext,
    "workspacePath" | "workspaceIdentity" | "workspaceRemoteSessionId" | "onOpenCodeViewer"
  >,
) {
  const patch = formatConversationFilePatch(item.path, item.patches);
  const { workspacePath, workspaceIdentity, workspaceRemoteSessionId, onOpenCodeViewer } = context;
  if (!patch || !onOpenCodeViewer) return;
  const relativePath = toWorkspaceRelativePath(workspacePath, item.path);
  onOpenCodeViewer({
    type: "patch",
    title: relativePath,
    path: item.path,
    patch,
    workspacePath,
    ...(workspaceIdentity ? { workspaceIdentity } : {}),
    ...(workspaceRemoteSessionId ? { workspaceRemoteSessionId } : {}),
  });
}

export function ConversationFileSummaryPanel({
  header,
  context,
  assistantText = "",
  variant = "timeline",
}: ConversationFileSummaryPanelProps) {
  const { intl } = useTCodeIntl();
  const genUiSources = useMemo(() => collectGenUiSourcePaths(assistantText), [assistantText]);
  const filtersSources = genUiSources.length > 0;
  const [open, setOpen] = useState(variant === "capsule");
  const [retryVersion, setRetryVersion] = useState(0);
  const [loadedDetails, setLoadedDetails] = useState<{
    key: string;
    result: V4ConversationFileChangesResult | null;
  } | null>(null);
  const [loadingDetails, setLoadingDetails] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [preview, setPreview] = useState<V4ConversationFileRewindPreviewResult | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cachePolicy: ConversationFileChangesRequestOptions["cachePolicy"] =
    header.state === "running" ? "in-flight" : "terminal";
  const fileChangesState = header.fileChanges?.state;
  // header 只有聚合值。按当前投影读取明细后过滤，不能把源文件行数从普通文件中猜着扣除。
  const requestKey = JSON.stringify([
    context.workspaceIdentity?.trim() || context.workspacePath,
    context.workspaceRemoteSessionId,
    context.sessionId,
    context.logEpoch,
    header.rowId,
    header.entityId,
    cachePolicy,
    header.fileChanges,
    retryVersion,
  ]);
  const settled = loadedDetails?.key === requestKey;
  const details = settled ? loadedDetails.result : null;
  const items = useMemo(
    () => details?.items.filter((item) => !matchesGenUiSourcePath(item.path, genUiSources)) ?? [],
    [details, genUiSources],
  );
  const summary =
    details && items.length !== details.items.length && header.fileChanges
      ? {
          ...header.fileChanges,
          files: items.length,
          additions: items.reduce((sum, item) => sum + (item.additions ?? 0), 0),
          deletions: items.reduce((sum, item) => sum + (item.deletions ?? 0), 0),
        }
      : header.fileChanges;

  const filesChangedLabel = intl.formatMessage(
    {
      id:
        summary?.files === 1
          ? "chat.changeSummary.filesChanged.one"
          : "chat.changeSummary.filesChanged.other",
    },
    { count: String(summary?.files ?? 0) },
  );
  const isReverted = summary?.state === "reverted";
  // 只有“本轮本来能撤销、只是被 session 锁住”才提示锁定原因；已撤销、运行时未就绪等不提示。
  const rewindLocked =
    context.fileRewindLocked === true && header.actions?.canRewindFiles === true && !isReverted;
  const canUndo =
    Boolean(context.applyFileRewind && context.previewFileRewind) &&
    header.actions?.canRewindFiles === true &&
    !isReverted;
  const target = useMemo<ConversationRowTarget | null>(
    () => (header.entityId ? { rowId: header.rowId, entityId: header.entityId } : null),
    [header.entityId, header.rowId],
  );
  const needsDetails = open || filtersSources;
  const fetchFileChanges = context.fetchFileChanges;

  useEffect(() => {
    if (!needsDetails || !fetchFileChanges || !target) return;

    let disposed = false;
    // 运行中的 fileChanges 是某个 projection revision 的局部结果；turn
    // 进入终态后必须废弃局部 details，并用可持久缓存的终态策略重新读取。
    // requestKey 已同步隔离旧结果；同一摘要展开重读时保留已加载内容，避免卸载按钮丢失焦点。
    setLoadingDetails(true);
    void fetchFileChanges(target, {
      cachePolicy,
      fileChangesState,
      fileChangesVersion: header.fileChanges?.version,
    }).then(
      (result) => {
        if (disposed) return;
        setLoadedDetails({ key: requestKey, result });
        setLoadingDetails(false);
      },
      (loadError: unknown) => {
        if (disposed) return;
        logger.warn("[ConversationFileSummaryPanel] 读取文件变更详情失败", {
          error: loadError instanceof Error ? loadError.message : String(loadError),
          rowId: target.rowId,
        });
        setLoadedDetails({ key: requestKey, result: null });
        setLoadingDetails(false);
      },
    );

    return () => {
      disposed = true;
    };
  }, [
    cachePolicy,
    fetchFileChanges,
    fileChangesState,
    header.fileChanges?.version,
    needsDetails,
    open,
    requestKey,
    retryVersion,
    target,
  ]);

  const handlePreviewRewind = useCallback(async () => {
    if (!context.previewFileRewind || !target) return;
    setDialogOpen(true);
    setPreviewLoading(true);
    setError(null);
    try {
      setPreview(await context.previewFileRewind(target));
    } catch {
      setError(intl.formatMessage({ id: "chat.changeSummary.rewindDialog.error" }));
    } finally {
      setPreviewLoading(false);
    }
  }, [context, intl, target]);

  const handleApply = useCallback(async () => {
    if (!context.applyFileRewind || !preview?.canApply || !target) return;
    setApplying(true);
    setError(null);
    try {
      const ack: CommandAck = await context.applyFileRewind(target);
      if (ack.status === "accepted" || ack.status === "duplicate") {
        setDialogOpen(false);
      } else {
        setError(
          ack.message ?? intl.formatMessage({ id: "chat.changeSummary.rewindDialog.error" }),
        );
      }
    } catch {
      setError(intl.formatMessage({ id: "chat.changeSummary.rewindDialog.error" }));
    } finally {
      setApplying(false);
    }
  }, [context, intl, preview?.canApply, target]);

  useEffect(() => {
    if (
      !details ||
      !header.fileChanges ||
      header.fileChanges.files <= 0 ||
      details.items.length > 0
    ) {
      return;
    }
    logger.warn("[ConversationFileSummaryPanel] 文件摘要详情为空", {
      expectedFiles: header.fileChanges.files,
      rowId: header.rowId,
      turnId: header.turnId,
    });
  }, [details, header.rowId, header.turnId, header.fileChanges]);

  // 在明细到达前不闪现源文件的聚合统计；读取失败后恢复原摘要，仍可展开重试。
  if (filtersSources && context.fetchFileChanges && target && !settled) return null;
  if (!summary || summary.files <= 0) return null;

  if (variant === "capsule") {
    const canViewAllChanges =
      !loadingDetails &&
      settled &&
      Boolean(details) &&
      Boolean(context.sessionId) &&
      Boolean(header.entityId) &&
      Boolean(context.onOpenCodeViewer) &&
      items.some((item) => item.patches.length > 0);
    return (
      <div>
        <div
          data-testid="status-git-heading"
          className="flex items-center justify-between gap-1 pl-2 pr-1 py-1"
        >
          <span
            data-status-git-title
            className="min-w-0 truncate text-ui-sm text-foreground-subtle"
          >
            {intl.formatMessage({ id: "chat.changeSummary.latest" })}
            {isReverted ? ` · ${intl.formatMessage({ id: "chat.changeSummary.reverted" })}` : ""}
          </span>
          <Button
            type="button"
            data-testid="status-git-view-all"
            variant="ghost"
            className="h-6 shrink-0 gap-1 border-0 pl-2 pr-1 text-ui-sm"
            disabled={!canViewAllChanges}
            onClick={(event) => {
              event.stopPropagation();
              if (!canViewAllChanges) return;
              const source = buildConversationTurnReviewSource({
                sessionId: context.sessionId,
                messageId: header.entityId,
                title: intl.formatMessage({ id: "sidePane.review" }),
                items,
                workspacePath: context.workspacePath,
                workspaceIdentity: context.workspaceIdentity,
                workspaceRemoteSessionId: context.workspaceRemoteSessionId,
              });
              if (source) context.onOpenCodeViewer?.(source);
            }}
            onPointerDown={(event) => event.stopPropagation()}
          >
            {intl.formatMessage({ id: "chat.statusPanel.viewAllChanges" })}
            <ChevronRightIcon className="size-4 shrink-0 text-foreground-subtle" />
          </Button>
        </div>
        {loadingDetails || !settled ? (
          <div className="flex items-center gap-2 p-2 text-ui-base text-foreground-subtle">
            <LoaderCircle className="size-4 animate-spin" />
            {intl.formatMessage({ id: "chat.changeSummary.rewindDialog.loading" })}
          </div>
        ) : !details ? (
          <Button
            type="button"
            variant="ghost"
            className="w-full text-ui-base"
            onClick={() => setRetryVersion((value) => value + 1)}
          >
            {intl.formatMessage({ id: "chat.changeSummary.retry" })}
          </Button>
        ) : (
          <ScrollFadeViewport
            data-testid="status-git-files"
            className="-mx-2 max-h-64 flex-none overscroll-y-contain px-2"
          >
            {items.map((item) => (
              <button
                key={item.path}
                type="button"
                title={item.path}
                disabled={!item.patches.length || !context.onOpenCodeViewer}
                className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-ui-base hover:bg-hover disabled:cursor-default"
                onClick={() => openDiff(item, context)}
              >
                <span className="min-w-0 flex-1 truncate">
                  <FileDisplayInline
                    path={item.path}
                    options={{
                      // 文件名组件默认 gap-1；胶囊内与 Git 行统一图标槽和文字起点。
                      className: "inline-flex max-w-full items-center gap-2",
                      basePath: context.workspacePath,
                      showFilePath: true,
                      fileNameClassName: "truncate text-ui-base font-normal text-foreground",
                    }}
                  />
                </span>
                {item.discontinuous ? (
                  <span className="text-ui-xs text-foreground-subtle">
                    {intl.formatMessage({ id: "chat.changeSummary.separateEdits" })}
                  </span>
                ) : item.patches.length === 0 ? (
                  <span
                    data-checkpoint-missing-gap="true"
                    className="shrink-0 text-ui-xs text-foreground-subtle"
                  >
                    {intl.formatMessage({ id: "chat.changeSummary.diffUnavailable" })}
                  </span>
                ) : (
                  <span className="shrink-0 text-ui-sm tabular-nums">
                    <span className="text-diff-added">+{item.additions}</span>{" "}
                    <span className="text-diff-removed">−{item.deletions}</span>
                  </span>
                )}
              </button>
            ))}
          </ScrollFadeViewport>
        )}
      </div>
    );
  }

  return (
    <>
      <Collapsible
        open={open}
        onOpenChange={setOpen}
        className="overflow-hidden rounded-xl border border-border bg-card shadow-none"
      >
        <div className="flex h-10 items-center justify-between gap-3 px-2 transition-colors hover:bg-hover">
          <CollapsibleTrigger asChild>
            <button
              type="button"
              className="flex h-full min-w-0 flex-1 items-center gap-2 px-1 text-left text-ui-base text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-input-border-focused"
              aria-label={intl.formatMessage({
                id: open ? "chat.changeSummary.collapse" : "chat.changeSummary.expand",
              })}
            >
              <ChevronRightIcon
                aria-hidden
                className={cn(
                  "size-3.5 shrink-0 text-foreground-subtlest transition-transform",
                  open ? "rotate-90" : "rotate-0",
                )}
              />
              <span className="min-w-0 truncate font-medium">{filesChangedLabel}</span>
              <span className="shrink-0 tabular-nums">
                <span className="text-diff-added">+{summary.additions}</span>{" "}
                <span className="text-diff-removed">-{summary.deletions}</span>
              </span>
              {isReverted ? (
                <span className="shrink-0 rounded-sm bg-input px-1.5 py-0.5 text-ui-xs text-foreground-subtle">
                  {intl.formatMessage({ id: "chat.changeSummary.reverted" })}
                </span>
              ) : null}
            </button>
          </CollapsibleTrigger>
          <FileRewindLockedHint
            locked={rewindLocked}
            triggerTestId={TID_V4_FILE_SUMMARY_UNDO_LOCKED}
          >
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={!canUndo || previewLoading || applying}
              onClick={handlePreviewRewind}
              title={intl.formatMessage({ id: "chat.changeSummary.rewind" })}
            >
              {previewLoading || applying ? (
                <LoaderCircle className="animate-spin" />
              ) : (
                <Undo2Icon />
              )}
              <span>{intl.formatMessage({ id: "chat.changeSummary.rewind" })}</span>
            </Button>
          </FileRewindLockedHint>
        </div>
        <CollapsibleContent>
          <div className="grid w-full border-t border-border">
            {loadingDetails ? (
              <div className="flex h-8 items-center gap-2 px-2 text-ui-base text-foreground-subtle">
                <LoaderCircle className="size-3.5 animate-spin" />
                {intl.formatMessage({
                  id: "chat.changeSummary.rewindDialog.loading",
                })}
              </div>
            ) : details && items.length === 0 ? (
              <div className="px-2 py-1.5 text-ui-base text-foreground-subtle">
                {intl.formatMessage({
                  id: "chat.changeSummary.diffUnavailable",
                })}
              </div>
            ) : (
              items.map((item) => (
                <ConversationFileSummaryRow key={item.path} item={item} context={context} />
              ))
            )}
          </div>
        </CollapsibleContent>
      </Collapsible>

      <ConversationFileRewindDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        preview={preview}
        previewLoading={previewLoading}
        applying={applying}
        error={error}
        onApply={handleApply}
        applyLocked={context.fileRewindLocked === true}
      />
    </>
  );
}
