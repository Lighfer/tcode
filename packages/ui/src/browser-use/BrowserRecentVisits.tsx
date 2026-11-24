import { useMemo } from "react";
import { Globe, X } from "lucide-react";
import { TID_BROWSER_RECENT_VISITS } from "@tcode/shared";
import { ControlHintTooltip } from "@/ControlHintTooltip.js";
import { Button } from "@/components/ui/button.js";
import { useTCodeIntl } from "@/i18n/IntlProvider.js";
import type { BrowserVisitRecord } from "@/store/browserRecentVisitsStore.js";

/** 内置浏览器空标签页展示当前会话最近访问记录列表。 */
export function BrowserRecentVisits({
  formatMessage,
  onOpen,
  onRemove,
  visits,
}: {
  formatMessage: (descriptor: { id: string }) => string;
  onOpen: (url: string) => void;
  onRemove?: (url: string) => void;
  visits: BrowserVisitRecord[];
}) {
  const { locale } = useTCodeIntl();
  const timeFormatter = useMemo(
    () => new Intl.DateTimeFormat(locale, { dateStyle: "short", timeStyle: "short" }),
    [locale],
  );
  return (
    <section
      aria-label={formatMessage({ id: "browser.recentVisits.title" })}
      data-testid={TID_BROWSER_RECENT_VISITS}
      className="absolute inset-0 z-10 overflow-y-auto bg-background px-4 py-5 sm:px-6"
    >
      <div
        data-testid="browser-recent-visits-content"
        className="absolute top-[40%] left-1/2 max-h-[calc(80%_-_40px)] w-[calc(100%_-_32px)] max-w-2xl -translate-x-1/2 -translate-y-1/2 overflow-y-auto sm:w-[calc(100%_-_48px)]"
      >
        <h2 className="mb-3 text-center text-ui-base font-medium text-foreground">
          {formatMessage({ id: "browser.recentVisits.title" })}
        </h2>
        <ul className="divide-y divide-border">
          {visits.map((visit) => (
            <li key={visit.url} className="flex min-w-0 items-center gap-1">
              <button
                type="button"
                data-browser-recent-url={visit.url}
                title={visit.url}
                onClick={() => onOpen(visit.url)}
                className="flex min-w-0 flex-1 items-center gap-3 px-2 py-3 text-left hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand"
              >
                {visit.faviconUrl ? (
                  <img
                    alt=""
                    src={visit.faviconUrl}
                    className="size-5 shrink-0 rounded-sm object-contain"
                    onError={(event) => {
                      event.currentTarget.hidden = true;
                    }}
                  />
                ) : (
                  <Globe aria-hidden="true" className="size-5 shrink-0 text-foreground-subtle" />
                )}
                <span className="min-w-0 flex-1">
                  <span className="flex min-w-0 items-center justify-between gap-3">
                    <span className="truncate text-ui-base font-medium text-foreground">
                      {visit.title || visit.url}
                    </span>
                    <time
                      dateTime={new Date(visit.lastVisitedAt).toISOString()}
                      className="shrink-0 text-ui-xs text-foreground-subtle"
                    >
                      {timeFormatter.format(visit.lastVisitedAt)}
                    </time>
                  </span>
                  <span className="block truncate text-ui-sm text-foreground-subtle">
                    {visit.url}
                  </span>
                </span>
              </button>
              {onRemove ? (
                <ControlHintTooltip title={formatMessage({ id: "browser.recentVisits.remove" })}>
                  <Button
                    type="button"
                    size="icon-md"
                    variant="ghost"
                    aria-label={formatMessage({ id: "browser.recentVisits.remove" })}
                    data-browser-recent-remove-url={visit.url}
                    className="mr-1 text-foreground-subtle"
                    onClick={() => onRemove(visit.url)}
                  >
                    <X aria-hidden="true" className="size-4" />
                  </Button>
                </ControlHintTooltip>
              ) : null}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
