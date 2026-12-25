import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowUpRightIcon,
  CheckIcon,
  CircleXIcon,
  CopyIcon,
  EllipsisIcon,
  MessageSquareIcon,
  RotateCcwIcon,
  Trash2Icon,
} from "lucide-react";
import {
  conversationShareArtifactUrlMaxMinutes,
  localizeConversationShareUrl,
  type ConversationShareManagedItem,
} from "@tcode/shared";
import { Button } from "@/components/ui/button.js";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu.js";
import { usePlatform } from "@/hooks/usePlatform.js";
import { useTCodeIntl } from "@/i18n/IntlProvider.js";

export interface SettingsShareTaskTarget {
  workspacePath: string;
  workspaceIdentity?: string;
  taskId: string;
}

export type ShareManageConfirmAction = {
  kind: "revoke" | "delete";
  item: ConversationShareManagedItem;
};

/**
 * 停止或删除分享前的确认文案：用服务端下发的真实签名 TTL 提示附件访问剩余分钟数；
 * 旧 Hub 缺少字段时回退通用文案，0 表示没有仍有效的附件地址。
 */
export function resolveShareManageConfirmDescription(action: ShareManageConfirmAction): {
  id: string;
  values?: { minutes: number };
} {
  const base = action.kind === "delete" ? "removeDescription" : "revokeDescription";
  const minutes = conversationShareArtifactUrlMaxMinutes(action.item);
  if (minutes === undefined) return { id: base };
  if (minutes === 0) {
    return { id: action.kind === "delete" ? base : "revokeDescriptionNoArtifactAccess" };
  }
  return { id: `${base}WithArtifactTtl`, values: { minutes } };
}

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const COPIED_FEEDBACK_MS = 1500;

export function useShareManageMessage() {
  const { intl, locale } = useTCodeIntl();
  const msg = useCallback(
    (id: string, values?: Record<string, string | number>) =>
      intl.formatMessage({ id: `conversationShare.manage.${id}` }, values),
    [intl],
  );
  return { msg, locale };
}

// 只用于展示：过期判定以服务端为准，这里不据此隐藏或改状态。
// 文案只支持 {key} 替换、没有复数规则，所以单复数用不同的 key。
function remainingMessage(expiresAt: number): { id: string; count?: number } {
  const remainingMs = expiresAt - Date.now();
  if (remainingMs >= DAY_MS) {
    const count = Math.floor(remainingMs / DAY_MS);
    return count === 1 ? { id: "remainingDay" } : { id: "remainingDays", count };
  }
  if (remainingMs >= HOUR_MS) {
    const count = Math.floor(remainingMs / HOUR_MS);
    return count === 1 ? { id: "remainingHour" } : { id: "remainingHours", count };
  }
  return { id: "remainingLessThanHour" };
}

/** 单条已分享对话的设置管理行，仅展示只读摘要与复制/跳转/撤销/恢复/删除动作。 */
export function ManagedShareRow({
  item,
  pending,
  error,
  target,
  onOpenTask,
  onConfirm,
  onRestore,
}: {
  item: ConversationShareManagedItem;
  pending: boolean;
  error?: string;
  target?: SettingsShareTaskTarget;
  onOpenTask?: (target: SettingsShareTaskTarget) => void;
  onConfirm: (action: ShareManageConfirmAction) => void;
  onRestore: () => void;
}) {
  const { msg, locale } = useShareManageMessage();
  const platform = usePlatform();
  const [copied, setCopied] = useState(false);
  const copiedTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(copiedTimer.current), []);
  const shareUrl = localizeConversationShareUrl(item.share_url, locale);
  const revoked = item.status === "revoked";
  const remaining = remainingMessage(item.expires_at);
  const formatTime = (timestamp: number) =>
    new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(
      new Date(timestamp),
    );
  const copyLabel = msg(copied ? "copied" : "copyLink");

  const handleCopy = () => {
    if (!navigator.clipboard?.writeText) return;
    void navigator.clipboard.writeText(shareUrl).then(() => {
      setCopied(true);
      window.clearTimeout(copiedTimer.current);
      copiedTimer.current = window.setTimeout(() => setCopied(false), COPIED_FEEDBACK_MS);
    });
  };

  return (
    <li
      data-testid="share-management-item"
      data-share-id={item.share_id}
      data-share-status={item.status}
      aria-busy={pending}
      className="min-w-0 px-4 py-3"
    >
      <div className="flex min-w-0 items-center justify-between gap-3">
        <h3
          className="min-w-0 truncate text-ui-base font-medium text-foreground"
          title={item.title}
        >
          {item.title}
        </h3>
        <span
          className={`shrink-0 rounded-lg px-2 py-0.5 text-ui-xs font-medium ${
            revoked
              ? "bg-warning-surface text-warning-surface-foreground"
              : "bg-success-surface text-success-surface-foreground"
          }`}
        >
          {msg(revoked ? "statusRevoked" : "statusActive")}
        </span>
      </div>
      <p
        className="mt-1 flex min-w-0 flex-wrap gap-x-1.5 text-ui-sm text-foreground-subtle"
        data-testid="share-management-summary"
      >
        <span>{msg(item.access_mode === "private" ? "visibilityPrivate" : "visibilityLink")}</span>
        {item.access_mode === "private" ? null : (
          <>
            <span aria-hidden="true">·</span>
            <span>
              {msg(
                item.access_mode === "public_importable" ? "importImportable" : "importReadonly",
              )}
            </span>
          </>
        )}
        <span aria-hidden="true">·</span>
        <span title={msg("expiresAt", { time: formatTime(item.expires_at) })}>
          {msg(
            remaining.id,
            remaining.count === undefined ? undefined : { count: remaining.count },
          )}
        </span>
      </p>
      <div className="mt-1 flex min-w-0 items-center justify-between gap-3">
        <span className="min-w-0 truncate text-ui-sm text-foreground-subtlest">
          {msg("createdAt", { time: formatTime(item.created_at) })}
        </span>
        <div className="flex shrink-0 items-center gap-1">
          {target && onOpenTask ? (
            <Button
              variant="ghost"
              size="icon"
              disabled={pending}
              aria-label={msg("openConversation")}
              title={msg("openConversation")}
              data-testid="share-management-open-conversation"
              onClick={() => onOpenTask(target)}
            >
              <MessageSquareIcon aria-hidden="true" />
            </Button>
          ) : null}
          <Button
            variant="ghost"
            size="icon"
            disabled={pending}
            aria-label={copyLabel}
            title={copyLabel}
            data-testid="share-management-copy"
            onClick={handleCopy}
          >
            {copied ? <CheckIcon aria-hidden="true" /> : <CopyIcon aria-hidden="true" />}
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label={msg("open")}
            title={msg("open")}
            data-testid="share-management-open"
            onClick={() => platform.openExternal(shareUrl)}
          >
            <ArrowUpRightIcon aria-hidden="true" />
          </Button>
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                disabled={pending}
                aria-label={msg("more")}
                title={msg("more")}
                data-testid="share-management-more"
              >
                <EllipsisIcon aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" data-testid="share-management-menu">
              {revoked ? (
                <DropdownMenuItem data-testid="share-management-restore" onSelect={onRestore}>
                  <RotateCcwIcon aria-hidden="true" />
                  {msg("restore")}
                </DropdownMenuItem>
              ) : (
                <DropdownMenuItem
                  data-testid="share-management-revoke"
                  onSelect={() => onConfirm({ kind: "revoke", item })}
                >
                  <CircleXIcon aria-hidden="true" />
                  {msg("revoke")}
                </DropdownMenuItem>
              )}
              <DropdownMenuItem
                variant="destructive"
                data-testid="share-management-delete"
                onSelect={() => onConfirm({ kind: "delete", item })}
              >
                <Trash2Icon aria-hidden="true" />
                {msg("remove")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      {error ? (
        <p role="alert" className="mt-1 text-ui-sm text-destructive">
          {error}
        </p>
      ) : null}
    </li>
  );
}
