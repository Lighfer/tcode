import { useCallback, useEffect, useRef, useState } from "react";
import type { ConversationShareManagedItem } from "@tcode/shared";
import { Button } from "@/components/ui/button.js";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog.js";
import { useBaseWorkspaceServices } from "@/hooks/useWorkspaceServices.js";
import { useTabStoreApi } from "@/store/TabStoreProvider.js";
import { isWorkspaceTab } from "@/store/tabStore.js";
import { useProjectDirectory } from "@/project-sidebar/ProjectDirectoryProvider.js";
import { getConversationShareErrorDetails } from "@/lib/conversationShareError.js";
import { logger } from "@/logger.js";
import {
  ManagedShareRow,
  resolveShareManageConfirmDescription,
  useShareManageMessage,
  type SettingsShareTaskTarget,
  type ShareManageConfirmAction,
} from "@/conversation-share-interaction/SettingsShareManagementRow.js";
import { resolveSettingsShareTargets } from "@/conversation-share-interaction/settingsShareTargetResolver.js";

export type { SettingsShareTaskTarget } from "@/conversation-share-interaction/SettingsShareManagementRow.js";

export interface SettingsShareManagementProps {
  /** TCode 内网 Hub 无云端登录；仅保留只读布尔覆盖供测试隔离未鉴权态。 */
  signedIn?: boolean;
  onOpenTask?: (target: SettingsShareTaskTarget) => void;
}

type LoadState = "loading" | "ready" | "login_required" | "error";

function logManageFailure(operation: string, error: unknown): void {
  // 只记录稳定字段：不记录凭证、分享码或响应正文。
  const details = getConversationShareErrorDetails(error);
  logger.warn("[conversation-share-manage] operation failed", {
    operation,
    kind: details.kind,
    status: details.status,
    code: details.code,
    requestId: details.requestId,
  });
}

/**
 * 设置页分享管理（桌面端，只读权限与有效期）。
 * 列表、分页游标、行状态与确认对话框只由本组件持有；服务端响应是唯一事实源，不做乐观更新。
 */
export function SettingsShareManagement({
  signedIn = true,
  onOpenTask,
}: SettingsShareManagementProps) {
  const { msg } = useShareManageMessage();
  const services = useBaseWorkspaceServices();
  const shareService = services.conversationShareService;
  const controller = services.windowControllerService;
  const projectService = services.projectService;
  const projectDirectory = useProjectDirectory();
  const tabStoreApi = useTabStoreApi();
  const [state, setState] = useState<LoadState>(signedIn ? "loading" : "login_required");
  const [items, setItems] = useState<ConversationShareManagedItem[]>([]);
  const [nextCursor, setNextCursor] = useState<string | undefined>();
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState(false);
  const [targets, setTargets] = useState<Readonly<Record<string, SettingsShareTaskTarget>>>({});
  const [pendingIds, setPendingIds] = useState<ReadonlySet<string>>(new Set());
  const [rowErrors, setRowErrors] = useState<Readonly<Record<string, string>>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<ShareManageConfirmAction | null>(null);
  // 登录态或重加载切换后，旧请求的响应不得写回新列表。
  const generationRef = useRef(0);

  // 跳转目标只读 Host 本地索引与项目树：命中才显示「跳转对话」，未命中（其他设备、已删除、旧分享）不显示。
  const resolveTargets = useCallback(
    async (page: readonly ConversationShareManagedItem[], generation: number) => {
      const taskIds = [
        ...new Set(
          page.flatMap((item) => (item.source_session_id ? [item.source_session_id] : [])),
        ),
      ];
      if (taskIds.length === 0 || (!controller && !projectService && !projectDirectory)) {
        logger.lifecycle.info("[conversation-share-manage] source sessions skipped", {
          pageSize: page.length,
          withSource: taskIds.length,
          hasController: Boolean(controller),
        });
        return;
      }
      try {
        const resolvedMap = await resolveSettingsShareTargets({
          page,
          taskIds,
          workspaceTabs: tabStoreApi.getState().tabs.filter(isWorkspaceTab),
          projectTasks: projectDirectory?.snapshots.flatMap((snapshot) => snapshot.tree.tasks),
          projectService,
          controller,
        });

        // 每页一次：本页有来源的条数与本机命中数，排查「为何没有跳转」只看这一条。
        logger.lifecycle.info("[conversation-share-manage] source sessions resolved", {
          pageSize: page.length,
          requested: taskIds.length,
          resolved: resolvedMap.size,
        });
        if (generationRef.current !== generation) return;
        setTargets((current) => {
          const next = { ...current };
          for (const [taskId, target] of resolvedMap) {
            next[taskId] = target;
          }
          return next;
        });
      } catch (error) {
        logger.lifecycle.warn("[conversation-share-manage] resolve source sessions failed", {
          count: taskIds.length,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    },
    [controller, projectDirectory, projectService, tabStoreApi],
  );

  const handleAuthLost = useCallback(() => {
    generationRef.current += 1;
    setItems([]);
    setNextCursor(undefined);
    setState("login_required");
  }, []);

  const loadFirstPage = useCallback(async () => {
    const generation = ++generationRef.current;
    if (!signedIn) {
      setState("login_required");
      return;
    }
    setState("loading");
    setTargets({});
    try {
      const page = await shareService.listManagedShares({});
      if (generationRef.current !== generation) return;
      setItems(page.items);
      setNextCursor(page.next_cursor);
      setState("ready");
      void resolveTargets(page.items, generation);
    } catch (error) {
      if (generationRef.current !== generation) return;
      logManageFailure("list", error);
      if (getConversationShareErrorDetails(error).kind === "authentication_required") {
        handleAuthLost();
        return;
      }
      setState("error");
    }
  }, [handleAuthLost, resolveTargets, shareService, signedIn]);

  useEffect(() => {
    void loadFirstPage();
  }, [loadFirstPage]);

  const loadMore = useCallback(async () => {
    if (!nextCursor || loadingMore) return;
    const generation = generationRef.current;
    setLoadingMore(true);
    setLoadMoreError(false);
    try {
      const page = await shareService.listManagedShares({ cursor: nextCursor });
      if (generationRef.current !== generation) return;
      setItems((current) => {
        const seen = new Set(current.map((item) => item.share_id));
        return [...current, ...page.items.filter((item) => !seen.has(item.share_id))];
      });
      setNextCursor(page.next_cursor);
      void resolveTargets(page.items, generation);
    } catch (error) {
      logManageFailure("list_more", error);
      if (generationRef.current !== generation) return;
      if (getConversationShareErrorDetails(error).kind === "authentication_required") {
        handleAuthLost();
      } else {
        setLoadMoreError(true);
      }
    } finally {
      setLoadingMore(false);
    }
  }, [handleAuthLost, loadingMore, nextCursor, resolveTargets, shareService]);

  const runRowOperation = useCallback(
    async (
      operation: string,
      shareId: string,
      run: () => Promise<ConversationShareManagedItem | null>,
    ) => {
      const generation = generationRef.current;
      setPendingIds((current) => new Set(current).add(shareId));
      setRowErrors(({ [shareId]: _cleared, ...rest }) => rest);
      setNotice(null);
      try {
        const result = await run();
        if (generationRef.current !== generation) return;
        setItems((current) =>
          result
            ? current.map((item) => (item.share_id === shareId ? result : item))
            : current.filter((item) => item.share_id !== shareId),
        );
      } catch (error) {
        logManageFailure(operation, error);
        if (generationRef.current !== generation) return;
        const kind = getConversationShareErrorDetails(error).kind;
        if (kind === "authentication_required") {
          handleAuthLost();
        } else if (kind === "not_found" || kind === "expired") {
          // 已过期或已不存在的分享不再可管理，按服务端结论从列表移除。
          setItems((current) => current.filter((item) => item.share_id !== shareId));
          setNotice(msg("rowRemovedNotice"));
        } else {
          setRowErrors((current) => ({
            ...current,
            [shareId]: msg(kind === "rate_limited" ? "rowRateLimited" : "rowFailed"),
          }));
        }
      } finally {
        setPendingIds((current) => {
          const next = new Set(current);
          next.delete(shareId);
          return next;
        });
      }
    },
    [handleAuthLost, msg],
  );

  const handleConfirm = () => {
    if (!confirm) return;
    const { item, kind } = confirm;
    setConfirm(null);
    if (kind === "revoke") {
      void runRowOperation("revoke", item.share_id, () =>
        shareService.revokeManagedShare(item.share_id),
      );
    } else {
      void runRowOperation("delete", item.share_id, async () => {
        await shareService.deleteManagedShare(item.share_id);
        return null;
      });
    }
  };
  const confirmDescription = confirm ? resolveShareManageConfirmDescription(confirm) : undefined;

  if (state === "login_required") {
    return (
      <section
        data-testid="share-management"
        data-state="login_required"
        className="rounded-xl border border-card-border bg-card p-6"
      >
        <h2 className="text-ui-base font-medium">{msg("loginTitle")}</h2>
        <p className="mt-2 text-ui-sm text-foreground-subtle">{msg("loginDescription")}</p>
        {signedIn ? (
          <Button
            className="mt-4"
            variant="outline"
            size="lg"
            data-testid="share-management-retry"
            onClick={() => void loadFirstPage()}
          >
            {msg("retry")}
          </Button>
        ) : null}
      </section>
    );
  }

  if (state !== "ready") {
    return (
      <section
        data-testid="share-management"
        data-state={state}
        className="rounded-xl border border-card-border bg-card p-6"
      >
        <p className="text-ui-sm text-foreground-subtle">
          {msg(state === "loading" ? "loading" : "loadFailed")}
        </p>
        {state === "error" ? (
          <Button className="mt-4" variant="outline" size="lg" onClick={() => void loadFirstPage()}>
            {msg("retry")}
          </Button>
        ) : null}
      </section>
    );
  }

  return (
    <section data-testid="share-management" data-state="ready" className="min-w-0">
      {notice ? (
        <p role="status" className="mb-4 text-ui-sm text-foreground-subtle">
          {notice}
        </p>
      ) : null}
      {items.length === 0 ? (
        <div className="rounded-xl border border-card-border bg-card p-6">
          <h2 className="text-ui-base font-medium">{msg("emptyTitle")}</h2>
          <p className="mt-2 text-ui-sm text-foreground-subtle">{msg("emptyDescription")}</p>
        </div>
      ) : (
        <ul
          className="min-w-0 divide-y divide-border overflow-hidden rounded-xl border border-card-border bg-card"
          data-testid="share-management-list"
        >
          {items.map((item) => (
            <ManagedShareRow
              key={item.share_id}
              item={item}
              pending={pendingIds.has(item.share_id)}
              error={rowErrors[item.share_id]}
              target={item.source_session_id ? targets[item.source_session_id] : undefined}
              onOpenTask={onOpenTask}
              onConfirm={setConfirm}
              onRestore={() =>
                void runRowOperation("restore", item.share_id, () =>
                  shareService.restoreManagedShare(item.share_id),
                )
              }
            />
          ))}
        </ul>
      )}
      {nextCursor ? (
        <div className="mt-4 flex flex-col items-center gap-2">
          <Button
            variant="outline"
            size="lg"
            disabled={loadingMore}
            onClick={() => void loadMore()}
            data-testid="share-management-load-more"
          >
            {msg(loadingMore ? "loadingMore" : "loadMore")}
          </Button>
          {loadMoreError ? (
            <p role="alert" className="text-ui-sm text-destructive">
              {msg("loadMoreFailed")}
            </p>
          ) : null}
        </div>
      ) : null}
      <AlertDialog open={confirm !== null} onOpenChange={(open) => !open && setConfirm(null)}>
        <AlertDialogContent data-testid="share-management-confirm" data-kind={confirm?.kind}>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {msg(confirm?.kind === "delete" ? "removeTitle" : "revokeTitle")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirmDescription
                ? msg(confirmDescription.id, confirmDescription.values)
                : undefined}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{msg("cancel")}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              data-testid="share-management-confirm-action"
              onClick={handleConfirm}
            >
              {msg(confirm?.kind === "delete" ? "remove" : "revoke")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
