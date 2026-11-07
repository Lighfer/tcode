import { createContext, useContext, type ReactNode } from "react";
import { Inbox } from "lucide-react";
import { Button } from "@/components/ui/button.js";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog.js";
import { useTCodeIntl } from "@/i18n/IntlProvider.js";
import { useHubMessageInbox } from "@/hooks/useHubMessageInbox.js";
import { isHubMessageExpired } from "@/hubMessageExpiry.js";
import { cn } from "@/components/lib/utils.js";
import { ControlHintTooltip } from "@/ControlHintTooltip.js";

const InboxContext = createContext<{ supported: boolean; unreadCount: number; openInbox(): void }>({
  supported: false,
  unreadCount: 0,
  openInbox() {},
});

export function HubMessageInboxProvider({ children }: { children: ReactNode }) {
  const inbox = useHubMessageInbox();
  const { intl, locale } = useTCodeIntl();
  return (
    <InboxContext.Provider value={inbox}>
      {children}
      <Dialog open={inbox.open} onOpenChange={inbox.setOpen}>
        <DialogContent
          className="max-h-[85dvh] max-w-3xl overflow-hidden"
          data-testid="hub-message-inbox"
        >
          <DialogHeader>
            <DialogTitle>{intl.formatMessage({ id: "hub.inbox.title" })}</DialogTitle>
            <DialogDescription>
              {intl.formatMessage({ id: "hub.inbox.description" })}
            </DialogDescription>
          </DialogHeader>
          {!inbox.messages.length ? (
            <p className="text-foreground-subtle">
              {intl.formatMessage({ id: "hub.inbox.empty" })}
            </p>
          ) : (
            <div className="grid min-h-0 min-w-0 gap-4 md:grid-cols-[14rem_minmax(0,1fr)]">
              <ul className="max-h-36 min-w-0 space-y-1 overflow-y-auto md:max-h-[55dvh]">
                {inbox.messages.map((message) => (
                  <li key={message.id}>
                    <button
                      type="button"
                      onClick={() => inbox.select(message.id)}
                      aria-pressed={inbox.selected?.id === message.id}
                      className={`w-full min-w-0 rounded-lg border p-3 text-left ${inbox.selected?.id === message.id ? "border-border-hover bg-card-selected" : "border-transparent hover:bg-hover"}`}
                    >
                      <span className="block break-words font-medium">{message.title}</span>
                      {message.readAt === null || isHubMessageExpired(message, inbox.now) ? (
                        <span className="flex items-center gap-2 text-ui-sm">
                          {message.readAt === null ? (
                            <span className="text-primary">
                              {intl.formatMessage({ id: "hub.inbox.unread" })}
                            </span>
                          ) : null}
                          {isHubMessageExpired(message, inbox.now) ? (
                            <span className="text-foreground-subtle">
                              {intl.formatMessage({ id: "hub.inbox.expired" })}
                            </span>
                          ) : null}
                        </span>
                      ) : null}
                    </button>
                  </li>
                ))}
              </ul>
              {inbox.selected ? (
                <article className="max-h-[45dvh] min-w-0 space-y-3 overflow-y-auto md:max-h-[55dvh]">
                  <h3 className="break-words text-ui-lg font-medium">{inbox.selected.title}</h3>
                  <p className="text-ui-sm text-foreground-subtle">
                    {new Date(inbox.selected.createdAt).toLocaleString(locale)}
                    {isHubMessageExpired(inbox.selected, inbox.now)
                      ? ` · ${intl.formatMessage({ id: "hub.inbox.expired" })}`
                      : ""}
                  </p>
                  <p
                    className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]"
                    data-testid="hub-message-body"
                  >
                    {inbox.selected.body}
                  </p>
                </article>
              ) : (
                <p>{intl.formatMessage({ id: "hub.inbox.choose" })}</p>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </InboxContext.Provider>
  );
}

export function HubMessageInboxButton({
  compact = false,
  className,
}: { compact?: boolean; className?: string } = {}) {
  const inbox = useContext(InboxContext);
  const { intl } = useTCodeIntl();
  if (!inbox.supported) return null;
  const title = intl.formatMessage({ id: "hub.inbox.open" });
  const count = inbox.unreadCount > 99 ? "99+" : String(inbox.unreadCount);
  const button = (
    <Button
      type="button"
      variant={compact ? "ghost" : "outline"}
      size={compact ? "icon-md" : "default"}
      className={cn(compact && "relative [app-region:no-drag]", className)}
      aria-label={title}
      onClick={() => inbox.openInbox()}
      data-testid="hub-message-inbox-open"
      data-unread-count={inbox.unreadCount}
    >
      <Inbox className={cn("size-4", !compact && "mr-2")} />
      {!compact ? title : null}
      {inbox.unreadCount ? (
        <span
          className={cn(
            "rounded-full bg-primary text-ui-xs text-primary-foreground",
            compact ? "absolute -right-1 -top-1 min-w-3 px-1" : "ml-auto px-2",
          )}
          aria-label={intl.formatMessage({ id: "hub.inbox.unread" })}
        >
          {count}
        </span>
      ) : null}
    </Button>
  );
  return compact ? (
    <ControlHintTooltip title={title} side="bottom">
      {button}
    </ControlHintTooltip>
  ) : (
    button
  );
}
