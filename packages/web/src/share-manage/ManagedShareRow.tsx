import { useEffect, useRef, useState } from "react";
import {
  localizeConversationShareUrl,
  type ConversationShareManagedItem,
  type ConversationShareManagedUpdateRequest,
} from "@tcode/shared";
import { Button } from "@tcode/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@tcode/ui/dropdown-menu";
import {
  ArrowUpRightIcon,
  CheckIcon,
  CircleXIcon,
  CopyIcon,
  EllipsisIcon,
  RotateCcwIcon,
  Trash2Icon,
} from "lucide-react";
import type { ConversationShareLandingLocale } from "../share/ConversationShareLandingPage.js";
import {
  formatShareRemaining,
  formatShareTime,
  formatShareTtl,
  shareImportPermissionOf,
  shareVisibilityOf,
  type ShareManageConfirmAction,
  type ShareManageCopy,
} from "./shareManageCopy.js";

const COPIED_FEEDBACK_MS = 1500;
const MENU_GROUP_LABEL_CLASS = "py-1 text-ui-sm font-normal";

/** 分享管理列表单行组件：展示状态、元信息及可见性/导入/有效期/撤销恢复删除菜单。 */
export function ManagedShareRow({
  item,
  copy,
  locale,
  pending,
  error,
  onUpdate,
  onConfirm,
  onRestore,
  ttlChoices,
}: {
  item: ConversationShareManagedItem;
  copy: ShareManageCopy;
  locale: ConversationShareLandingLocale;
  pending: boolean;
  error?: string;
  onUpdate: (change: ConversationShareManagedUpdateRequest) => void;
  onConfirm: (action: ShareManageConfirmAction) => void;
  onRestore: () => void;
  /** 服务端范围内的有效期选项；为空时不显示有效期分组。 */
  ttlChoices: readonly number[];
}) {
  const [copied, setCopied] = useState(false);
  const copiedTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(copiedTimer.current), []);
  const shareUrl = localizeConversationShareUrl(item.share_url, locale);
  const visibility = shareVisibilityOf(item.access_mode);
  const importPermission = shareImportPermissionOf(item.access_mode);
  const revoked = item.status === "revoked";
  const expiresAtText = copy.expiresAt.replace("{time}", formatShareTime(item.expires_at, locale));
  const copyLabel = copied ? copy.copied : copy.copyLink;

  const handleCopy = () => {
    void navigator.clipboard.writeText(shareUrl).then(() => {
      setCopied(true);
      window.clearTimeout(copiedTimer.current);
      copiedTimer.current = window.setTimeout(() => setCopied(false), COPIED_FEEDBACK_MS);
    });
  };

  return (
    <li
      data-share-manage-item={item.share_id}
      data-share-manage-status={item.status}
      aria-busy={pending}
      className="min-w-0 px-4 py-3"
    >
      <div className="flex min-w-0 items-center justify-between gap-3">
        <h2
          className="min-w-0 truncate text-ui-base font-medium text-foreground"
          title={item.title}
        >
          {item.title}
        </h2>
        <span
          className={`shrink-0 rounded-lg px-2 py-0.5 text-ui-xs font-medium ${
            revoked
              ? "bg-warning-surface text-warning-surface-foreground"
              : "bg-success-surface text-success-surface-foreground"
          }`}
        >
          {revoked ? copy.statusRevoked : copy.statusActive}
        </span>
      </div>
      <p
        className="mt-1 flex min-w-0 flex-wrap gap-x-1.5 text-ui-sm text-foreground-subtle"
        data-share-manage-summary={item.access_mode}
      >
        <span>{visibility === "private" ? copy.visibilityPrivate : copy.visibilityLink}</span>
        {visibility === "link" ? (
          <>
            <span aria-hidden="true">·</span>
            <span>
              {importPermission === "importable" ? copy.importImportable : copy.importReadonly}
            </span>
          </>
        ) : null}
        <span aria-hidden="true">·</span>
        <span data-share-manage-expires-at={item.expires_at} title={expiresAtText}>
          {formatShareRemaining(copy, item.expires_at)}
        </span>
      </p>
      <div className="mt-1 flex min-w-0 items-center justify-between gap-3">
        <span className="min-w-0 truncate text-ui-sm text-foreground-subtlest">
          {copy.createdAt.replace("{time}", formatShareTime(item.created_at, locale))}
        </span>
        <div className="flex shrink-0 items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            disabled={pending}
            onClick={handleCopy}
            aria-label={copyLabel}
            title={copyLabel}
          >
            {copied ? <CheckIcon aria-hidden="true" /> : <CopyIcon aria-hidden="true" />}
          </Button>
          <Button asChild variant="ghost" size="icon">
            <a
              href={shareUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={copy.open}
              title={copy.open}
            >
              <ArrowUpRightIcon aria-hidden="true" />
            </a>
          </Button>
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                disabled={pending}
                aria-label={copy.more}
                title={copy.more}
                data-share-manage-more="true"
              >
                <EllipsisIcon aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" data-share-manage-menu="true">
              <DropdownMenuLabel className={MENU_GROUP_LABEL_CLASS}>
                {copy.visibilityLabel}
              </DropdownMenuLabel>
              <DropdownMenuRadioGroup
                value={visibility}
                data-share-manage-visibility="true"
                onValueChange={(value) => {
                  if (value === visibility) return;
                  if (value === "link") onConfirm({ kind: "make_public", item });
                  else onUpdate({ access_mode: "private" });
                }}
              >
                <DropdownMenuRadioItem value="private">
                  {copy.visibilityPrivate}
                </DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="link">{copy.visibilityLink}</DropdownMenuRadioItem>
              </DropdownMenuRadioGroup>
              <DropdownMenuSeparator />
              <DropdownMenuLabel className={MENU_GROUP_LABEL_CLASS}>
                {copy.importLabel}
              </DropdownMenuLabel>
              <DropdownMenuRadioGroup
                value={importPermission}
                data-share-manage-import="true"
                onValueChange={(value) => {
                  if (value === importPermission) return;
                  onUpdate({
                    access_mode: value === "importable" ? "public_importable" : "public_readonly",
                  });
                }}
              >
                <DropdownMenuRadioItem value="readonly" disabled={visibility === "private"}>
                  {copy.importReadonly}
                </DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="importable" disabled={visibility === "private"}>
                  {copy.importImportable}
                </DropdownMenuRadioItem>
              </DropdownMenuRadioGroup>
              <DropdownMenuSeparator />
              {ttlChoices.length > 0 ? (
                <>
                  <DropdownMenuLabel className={MENU_GROUP_LABEL_CLASS}>
                    {copy.expiryLabel}
                  </DropdownMenuLabel>
                  <DropdownMenuGroup data-share-manage-expiry="true">
                    {ttlChoices.map((ttlMs) => (
                      <DropdownMenuItem
                        key={ttlMs}
                        data-share-manage-ttl={ttlMs}
                        onSelect={() => onUpdate({ ttl_ms: ttlMs })}
                      >
                        {formatShareTtl(copy, ttlMs)}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuGroup>
                  <DropdownMenuSeparator />
                </>
              ) : null}
              {revoked ? (
                <DropdownMenuItem onSelect={onRestore}>
                  <RotateCcwIcon aria-hidden="true" />
                  {copy.restore}
                </DropdownMenuItem>
              ) : (
                <DropdownMenuItem onSelect={() => onConfirm({ kind: "revoke", item })}>
                  <CircleXIcon aria-hidden="true" />
                  {copy.revoke}
                </DropdownMenuItem>
              )}
              <DropdownMenuItem
                variant="destructive"
                onSelect={() => onConfirm({ kind: "delete", item })}
              >
                <Trash2Icon aria-hidden="true" />
                {copy.remove}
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
