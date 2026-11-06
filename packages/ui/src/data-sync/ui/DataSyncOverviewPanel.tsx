import { ChevronRight } from "lucide-react";

import { Checkbox } from "@/components/ui/checkbox.js";

import { DATA_SYNC_CATEGORIES } from "@/data-sync/app/categories.js";
import type { DataSyncCategoryId } from "@/data-sync/contract.js";

import { resolveDataSyncCheckState } from "@/data-sync/domain/compare.js";
import { useDataSyncProviders } from "@/data-sync/app/useDataSyncProviders.js";
import { DataSyncProvidersOverviewRow } from "@/data-sync/ui/DataSyncProvidersPanel.js";
import { type DataSyncCategoryView } from "@/data-sync/app/useDataSyncDialog.js";

import { type FormatMessage } from "./dataSyncPresentation.js";
export function OverviewPanel(props: {
  reversed?: boolean;
  providers: ReturnType<typeof useDataSyncProviders>;
  views: Readonly<Record<string, DataSyncCategoryView>>;
  disabled: boolean;
  formatMessage: FormatMessage;
  onNavigate(id: "providers" | DataSyncCategoryId): void;
  onSelectionChange(id: DataSyncCategoryId, keys: Iterable<string>): void;
}) {
  const { formatMessage } = props;
  return (
    <div
      data-testid="remote-sync-overview-table"
      className="flex h-full min-h-0 flex-col overflow-hidden rounded-xl border border-border bg-background/50"
    >
      <div className="min-h-0 overflow-y-auto p-2">
        <div className="sticky top-0 z-10 grid grid-cols-[32px_minmax(0,1fr)_64px_64px_minmax(120px,220px)] gap-4 border-b border-border bg-surface px-4 py-3 text-ui-base font-medium text-foreground-subtle">
          <span aria-hidden="true" />
          <span>{formatMessage({ id: "remoteSync.overview.column.category" })}</span>
          <span className="text-center">
            {formatMessage({ id: "remoteSync.overview.column.local" })}
          </span>
          <span className="text-center">
            {formatMessage({ id: "remoteSync.overview.column.remote" })}
          </span>
          <span aria-hidden="true" />
        </div>
        <div className="mt-1 flex flex-col gap-1">
          <DataSyncProvidersOverviewRow
            reversed={props.reversed}
            state={props.providers}
            label={formatMessage({ id: "remoteSync.category.providers" })}
            onNavigate={() => props.onNavigate("providers")}
          />
          {DATA_SYNC_CATEGORIES.map((category) => {
            const view = props.views[category.id];
            if (!view) return null;
            const selectableKeys = view.rows.filter((row) => row.selectable).map((row) => row.key);
            const label = formatMessage({ id: `remoteSync.category.${category.id}` });
            return (
              <div
                key={category.id}
                className="grid grid-cols-[32px_minmax(0,1fr)] items-center gap-4 rounded-lg bg-background px-4 transition-colors hover:bg-surface-hover/50"
              >
                {/* 勾选框与整行跳转分开：点勾选框不进入分类页。 */}
                <Checkbox
                  data-testid={`remote-sync-overview-checkbox-${category.id}`}
                  aria-label={label}
                  checked={resolveDataSyncCheckState(view.rows, view.selected)}
                  disabled={props.disabled || selectableKeys.length === 0}
                  onCheckedChange={(checked) =>
                    props.onSelectionChange(category.id, checked === true ? selectableKeys : [])
                  }
                />
                <button
                  type="button"
                  data-testid={`remote-sync-overview-${category.id}`}
                  onClick={() => props.onNavigate(category.id)}
                  className="grid w-full grid-cols-[minmax(0,1fr)_64px_64px_minmax(120px,220px)] items-center gap-4 py-3 text-left text-ui-base"
                >
                  <span className="truncate font-medium text-foreground">{label}</span>
                  <span
                    data-testid={`remote-sync-overview-local-${category.id}`}
                    className="text-center tabular-nums text-foreground-subtle"
                  >
                    {view.phase === "ready" ? view.localCount : "–"}
                  </span>
                  <span
                    data-testid={`remote-sync-overview-remote-${category.id}`}
                    className="text-center tabular-nums text-foreground-subtle"
                  >
                    {view.phase === "ready" ? view.remoteCount : "–"}
                  </span>
                  <span className="flex min-w-0 items-center justify-end gap-2 text-foreground-subtle">
                    <span className="truncate text-right">
                      {view.phase === "loading"
                        ? formatMessage({ id: "remoteSync.overview.loading" })
                        : view.phase === "error"
                          ? formatMessage({ id: "remoteSync.overview.loadFailed" })
                          : selectableKeys.length === 0 && view.localCount === view.remoteCount
                            ? formatMessage({ id: "remoteSync.difference.matching" })
                            : formatMessage(
                                { id: "remoteSync.difference.changes" },
                                { count: selectableKeys.length },
                              )}
                    </span>
                    <ChevronRight className="size-3.5 shrink-0" aria-hidden="true" />
                  </span>
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
