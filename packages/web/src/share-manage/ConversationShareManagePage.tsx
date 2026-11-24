import { useCallback, useEffect, useState } from "react";
import { conversationShareTtlChoices, type ConversationShareManagedItem } from "@tcode/shared";
import { applyTheme, type Theme } from "@tcode/ui/useTheme";
import { Button } from "@tcode/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@tcode/ui/alert-dialog";
import {
  ConversationShareLandingStatus,
  ShareBrandMark,
  ShareThemeToggle,
  type ConversationShareLandingLocale,
  type ConversationShareLandingState,
} from "../share/ConversationShareLandingPage.js";
import type { ConversationShareManageApi } from "./contract.js";
import { errorKindOf, logManageFailure } from "./manageFailure.js";
import { ManagedShareRow } from "./ManagedShareRow.js";
import { SHARE_MANAGE_COPY, type ShareManageConfirmAction } from "./shareManageCopy.js";

/**
 * Web 分享管理页加载器与状态拥有者：
 * - 无云账户登录态或服务端返回 401 时，展示桌面端设备凭据说明，不跳转云端 OAuth；
 * - 列表分页游标、行并发锁与确认框状态统一收敛于此，以服务端响应为唯一事实源。
 */
export function ConversationShareManageLoader({
  client,
  getAccessToken,
  onLogout,
  locale,
  theme,
}: {
  client: ConversationShareManageApi;
  getAccessToken: () => string | null;
  onLogout: () => void;
  locale: ConversationShareLandingLocale;
  theme?: Theme;
}) {
  const copy = SHARE_MANAGE_COPY[locale];
  const [state, setState] = useState<
    Exclude<ConversationShareLandingState, { kind: "ready" }> | { kind: "ready" }
  >({
    kind: "loading",
  });
  const [items, setItems] = useState<ConversationShareManagedItem[]>([]);
  const [nextCursor, setNextCursor] = useState<string | undefined>();
  const [ttlChoices, setTtlChoices] = useState<readonly number[]>([]);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState(false);
  const [pendingIds, setPendingIds] = useState<ReadonlySet<string>>(new Set());
  const [rowErrors, setRowErrors] = useState<Readonly<Record<string, string>>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<ShareManageConfirmAction | null>(null);
  const [activeTheme, setActiveTheme] = useState<Theme>(theme ?? "zai-light");

  useEffect(() => {
    document.title = `${copy.pageTitle} · ${copy.brand}`;
  }, [copy.brand, copy.pageTitle]);

  const handleThemeChange = useCallback((nextTheme: Theme) => {
    localStorage.setItem("tcode-theme", nextTheme);
    setActiveTheme(nextTheme);
    applyTheme(nextTheme);
  }, []);

  const requireSignedOut = useCallback(() => {
    onLogout();
    setState({ kind: "login_required" });
  }, [onLogout]);

  const loadFirstPage = useCallback(async () => {
    const token = getAccessToken();
    if (!token) {
      setState({ kind: "login_required" });
      return;
    }
    setState({ kind: "loading" });
    // capabilities 独立读取不阻塞列表；若返回时凭据已失效则直接丢弃。
    client.ttlOptions(token).then(
      (ttlOptions) => {
        if (getAccessToken() !== token) return;
        setTtlChoices(ttlOptions ? conversationShareTtlChoices(ttlOptions) : []);
      },
      (error: unknown) => {
        if (getAccessToken() !== token) return;
        logManageFailure("capabilities", error);
        if (errorKindOf(error) === "authentication_required") requireSignedOut();
      },
    );
    try {
      const page = await client.list(token);
      if (getAccessToken() !== token) return;
      setItems(page.items);
      setNextCursor(page.next_cursor);
      setState({ kind: "ready" });
    } catch (error) {
      if (getAccessToken() !== token) return;
      logManageFailure("list", error);
      const kind = errorKindOf(error);
      if (kind === "authentication_required") {
        requireSignedOut();
        return;
      }
      setState({ kind: "error", error: kind });
    }
  }, [client, getAccessToken, requireSignedOut]);

  useEffect(() => {
    void loadFirstPage();
  }, [loadFirstPage]);

  const loadMore = useCallback(async () => {
    const token = getAccessToken();
    if (!token || !nextCursor || loadingMore) return;
    setLoadingMore(true);
    setLoadMoreError(false);
    try {
      const page = await client.list(token, nextCursor);
      setItems((current) => {
        const seen = new Set(current.map((item) => item.share_id));
        return [...current, ...page.items.filter((item) => !seen.has(item.share_id))];
      });
      setNextCursor(page.next_cursor);
    } catch (error) {
      logManageFailure("list_more", error);
      if (errorKindOf(error) === "authentication_required") requireSignedOut();
      else setLoadMoreError(true);
    } finally {
      setLoadingMore(false);
    }
  }, [client, getAccessToken, loadingMore, nextCursor, requireSignedOut]);

  const runRowOperation = useCallback(
    async (
      operation: string,
      shareId: string,
      run: (token: string) => Promise<ConversationShareManagedItem | null>,
    ) => {
      const token = getAccessToken();
      if (!token) {
        setState({ kind: "login_required" });
        return;
      }
      setPendingIds((current) => new Set(current).add(shareId));
      setRowErrors(({ [shareId]: _cleared, ...rest }) => rest);
      setNotice(null);
      try {
        const result = await run(token);
        setItems((current) =>
          result
            ? current.map((item) => (item.share_id === shareId ? result : item))
            : current.filter((item) => item.share_id !== shareId),
        );
      } catch (error) {
        logManageFailure(operation, error);
        const kind = errorKindOf(error);
        if (kind === "authentication_required") {
          requireSignedOut();
        } else if (kind === "not_found" || kind === "expired") {
          setItems((current) => current.filter((item) => item.share_id !== shareId));
          setNotice(copy.rowRemovedNotice);
        } else {
          setRowErrors((current) => ({
            ...current,
            [shareId]: kind === "rate_limited" ? copy.rowRateLimited : copy.rowFailed,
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
    [copy.rowFailed, copy.rowRateLimited, copy.rowRemovedNotice, getAccessToken, requireSignedOut],
  );

  const handleConfirm = () => {
    if (!confirm) return;
    const { item } = confirm;
    setConfirm(null);
    if (confirm.kind === "make_public") {
      void runRowOperation("update", item.share_id, (token) =>
        client.update(token, item.share_id, { access_mode: "public_readonly" }),
      );
    } else if (confirm.kind === "revoke") {
      void runRowOperation("revoke", item.share_id, (token) => client.revoke(token, item.share_id));
    } else {
      void runRowOperation("delete", item.share_id, async (token) => {
        await client.remove(token, item.share_id);
        return null;
      });
    }
  };

  if (state.kind !== "ready") {
    return (
      <ConversationShareLandingStatus
        state={state}
        locale={locale}
        onRetry={() => void loadFirstPage()}
        loginCopy={{ title: copy.loginTitle, description: copy.loginDescription }}
      />
    );
  }

  const confirmCopy = confirm
    ? confirm.kind === "make_public"
      ? {
          title: copy.makePublicTitle,
          description: copy.makePublicDescription,
          action: copy.makePublicConfirm,
        }
      : confirm.kind === "revoke"
        ? { title: copy.revokeTitle, description: copy.revokeDescription, action: copy.revoke }
        : { title: copy.removeTitle, description: copy.removeDescription, action: copy.remove }
    : null;

  return (
    <main
      className="h-full min-h-0 overflow-x-hidden overflow-y-auto bg-background text-foreground [scrollbar-gutter:stable]"
      data-share-manage-page="true"
    >
      <header className="sticky top-0 z-20 border-b border-border bg-background">
        <div className="mx-auto flex h-16 w-full max-w-4xl items-center gap-4 px-4 sm:px-8">
          <div
            data-share-manage-brand="true"
            className="flex shrink-0 items-center gap-2 text-ui-lg font-semibold text-foreground"
            aria-label={copy.brand}
          >
            <ShareBrandMark />
          </div>
          <h1 className="min-w-0 flex-1 truncate text-ui-lg font-medium">{copy.pageTitle}</h1>
          <ShareThemeToggle theme={activeTheme} copy={copy} onThemeChange={handleThemeChange} />
        </div>
      </header>
      <div className="mx-auto w-full max-w-4xl px-4 py-6 sm:px-8">
        {notice ? (
          <p role="status" className="mb-4 text-ui-sm text-foreground-subtle">
            {notice}
          </p>
        ) : null}
        {items.length === 0 ? (
          <section className="rounded-xl border border-card-border bg-card p-6">
            <h2 className="text-ui-base font-medium">{copy.emptyTitle}</h2>
            <p className="mt-2 text-ui-sm text-foreground-subtle">{copy.emptyDescription}</p>
          </section>
        ) : (
          <ul
            className="min-w-0 divide-y divide-border overflow-hidden rounded-xl border border-card-border bg-card"
            data-share-manage-list="true"
          >
            {items.map((item) => (
              <ManagedShareRow
                key={item.share_id}
                item={item}
                copy={copy}
                locale={locale}
                pending={pendingIds.has(item.share_id)}
                error={rowErrors[item.share_id]}
                onConfirm={setConfirm}
                ttlChoices={ttlChoices}
                onUpdate={(change) =>
                  void runRowOperation("update", item.share_id, (token) =>
                    client.update(token, item.share_id, change),
                  )
                }
                onRestore={() =>
                  void runRowOperation("restore", item.share_id, (token) =>
                    client.restore(token, item.share_id),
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
              data-share-manage-load-more="true"
            >
              {loadingMore ? copy.loadingMore : copy.loadMore}
            </Button>
            {loadMoreError ? (
              <p role="alert" className="text-ui-sm text-destructive">
                {copy.loadMoreFailed}
              </p>
            ) : null}
          </div>
        ) : null}
      </div>
      <AlertDialog open={confirm !== null} onOpenChange={(open) => !open && setConfirm(null)}>
        <AlertDialogContent data-share-manage-confirm={confirm?.kind}>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirmCopy?.title}</AlertDialogTitle>
            <AlertDialogDescription>{confirmCopy?.description}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{copy.cancel}</AlertDialogCancel>
            <AlertDialogAction
              variant={confirm?.kind === "make_public" ? "default" : "destructive"}
              onClick={handleConfirm}
            >
              {confirmCopy?.action}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </main>
  );
}
