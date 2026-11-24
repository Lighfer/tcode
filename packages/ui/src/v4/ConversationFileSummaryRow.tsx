import type { V4ConversationFileChangesResult } from "@tcode/shared/tcode-protocol-v4";
import { Button } from "@/components/ui/button.js";
import { cn } from "@/components/lib/utils.js";
import { useTCodeIntl } from "@/i18n/IntlProvider.js";
import { FileDisplayInline } from "@/lib/fileDisplay.js";
import { toWorkspaceRelativePath } from "@/lib/taskChangeSummary.js";
import { buildChangeSummaryFilePreviewSource } from "@/messageChangeSummaryPreview.js";
import { OpenSplitButton } from "@/OpenSplitButton.js";
import type { ConversationRowRenderContext } from "@/v4/conversationRowContext.js";

export type FileChangeItem = V4ConversationFileChangesResult["items"][number];

function formatPatch(path: string, patches: FileChangeItem["patches"]): string {
  if (patches.length === 0) return "";
  const lines = [`--- a/${path}`, `+++ b/${path}`];
  for (const patch of patches) {
    lines.push(
      `@@ -${patch.oldStart},${patch.oldLines} +${patch.newStart},${patch.newLines} @@`,
      ...patch.lines,
    );
  }
  return lines.join("\n");
}

function openDiff(
  item: FileChangeItem,
  context: Pick<
    ConversationRowRenderContext,
    "workspacePath" | "workspaceIdentity" | "workspaceRemoteSessionId" | "onOpenCodeViewer"
  >,
) {
  const patch = formatPatch(item.path, item.patches);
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

/** 渲染变更摘要面板中的单个文件变更行，提供Diff审查与文件打开/定位入口。 */
export function ConversationFileSummaryRow({
  item,
  context,
}: {
  item: FileChangeItem;
  context: ConversationRowRenderContext;
}) {
  const { intl } = useTCodeIntl();
  const relativePath = toWorkspaceRelativePath(context.workspacePath, item.path);
  const canReview = item.patches.length > 0 && Boolean(context.onOpenCodeViewer);
  const filePreviewSource = buildChangeSummaryFilePreviewSource({
    path: item.path,
    relativePath,
    workspacePath: context.workspacePath,
    workspaceIdentity: context.workspaceIdentity,
    workspaceRemoteSessionId: context.workspaceRemoteSessionId,
  });

  return (
    <div className="w-full overflow-hidden bg-background/50">
      <div
        aria-disabled={!canReview}
        className={cn(
          "flex w-full items-center gap-1 px-2 py-2 text-left transition-colors",
          canReview ? "cursor-pointer hover:bg-hover/30" : "cursor-default",
        )}
        onClick={() => openDiff(item, context)}
        onKeyDown={(event) => {
          if (event.key !== "Enter" && event.key !== " ") return;
          event.preventDefault();
          openDiff(item, context);
        }}
        role="button"
        tabIndex={canReview ? 0 : -1}
        title={item.path}
      >
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <div className="flex min-w-0 items-center">
            <FileDisplayInline
              path={item.path}
              options={{
                basePath: context.workspacePath,
                showFilePath: true,
                className: "inline-flex min-w-0 max-w-full items-center gap-1.5",
                fileNameClassName: "truncate text-ui-base font-medium text-foreground",
                filePathClassName: "truncate text-ui-base text-foreground-subtlest",
              }}
            />
          </div>
          {/* 修复原因：writeCount 是撤销预检使用的操作轨迹，摘要行已经用 +/- 表达最终结果；
              在这里展示会把内部操作次数误当成变更指标，因此只在撤销弹窗保留。 */}
          <span className="flex shrink-0 items-center gap-2 tabular-nums text-ui-base">
            {item.additions > 0 ? <span className="text-diff-added">+{item.additions}</span> : null}
            {item.deletions > 0 ? (
              <span className="text-diff-removed">-{item.deletions}</span>
            ) : null}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="default"
            aria-label={intl.formatMessage({
              id: "chat.changeSummary.review",
            })}
            title={intl.formatMessage({
              id: "chat.changeSummary.review",
            })}
            disabled={!canReview}
            className="h-7 gap-1.5 rounded-lg bg-input px-2 text-ui-base"
            onClick={(event) => {
              event.stopPropagation();
              openDiff(item, context);
            }}
            onPointerDown={(event) => event.stopPropagation()}
          >
            <span>
              {intl.formatMessage({
                id: "chat.changeSummary.review",
              })}
            </span>
          </Button>
          <OpenSplitButton
            target={{
              type: "file",
              path: item.path,
              title: relativePath,
              label: relativePath,
              previewSource: filePreviewSource,
            }}
            onOpenCodeViewer={context.onOpenCodeViewer}
            hideOpenWithMenu={context.compactForRemoteControl === true}
            stopPropagation
          />
        </div>
      </div>
    </div>
  );
}
