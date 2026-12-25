import { useCallback, useMemo, useRef, type ReactNode, type Ref } from "react";
import { MarkdownSelectionTooltip } from "@/v4/MarkdownSelectionTooltip.js";
import type { MarkdownSelectionTarget } from "@/lib/conversationSelectionReference.js";
import { MessageResponse } from "@/components/ai-elements/message.js";
import type { CodePreviewSettings } from "@/lib/codePreviewSettings.js";
import { resolveMarkdownDocumentBaseDirectory } from "@/lib/markdownFileLink.js";
import type { Theme } from "@/useTheme.js";

interface MarkdownPreviewContentProps {
  content: string;
  sourceKey?: string;
  sourceTitle?: string;
  sourcePath?: string;
  selectionTarget?: MarkdownSelectionTarget;
  workspacePath?: string;
  /** 应用主题（store 耦合剥离）：透传给 markdown 渲染，缺省按 "system" 兜底。 */
  theme?: Theme;
  /** 代码预览设置（store 耦合剥离）：透传给 markdown 渲染，需保持引用稳定。 */
  codePreviewSettings?: CodePreviewSettings;
  onOpenBrowserUrl?: (url: string) => void;
  /** 根节点就是滚动容器；刷新预览时 PreviewPane 靠它记录并恢复滚动位置（见 previewPaneRefresh.spec.md）。 */
  scrollContainerRef?: Ref<HTMLDivElement>;
  /** 接在渲染内容之后、同一滚动容器里的附加内容（例如部分显示警告横条）。 */
  footer?: ReactNode;
}

export function MarkdownPreviewContent({
  content,
  sourceKey,
  sourceTitle,
  sourcePath,
  selectionTarget,
  workspacePath,
  theme,
  codePreviewSettings,
  onOpenBrowserUrl,
  scrollContainerRef,
  footer,
}: MarkdownPreviewContentProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const assignRootRef = useCallback(
    (node: HTMLDivElement | null) => {
      rootRef.current = node;
      if (typeof scrollContainerRef === "function") {
        scrollContainerRef(node);
      } else if (scrollContainerRef) {
        (scrollContainerRef as { current: HTMLDivElement | null }).current = node;
      }
    },
    [scrollContainerRef],
  );
  const selectionScope = useMemo(
    () => ({}),
    [content, sourceKey, sourcePath, selectionTarget?.workspaceKey, selectionTarget?.sessionId],
  );
  // 相对图片与链接以 Markdown 文件所在目录为基准，而不是工作区根（规则见 previewPaneMarkdownContent.spec.md）。
  const relativeLinkBaseDirectory = useMemo(
    () => resolveMarkdownDocumentBaseDirectory(workspacePath, sourcePath),
    [sourcePath, workspacePath],
  );
  return (
    <div
      ref={assignRootRef}
      data-markdown-preview="true"
      className="w-full h-full bg-background overflow-auto"
    >
      {selectionTarget && sourceKey ? (
        <MarkdownSelectionTooltip
          scopeKey={selectionScope}
          rootRef={rootRef}
          sourceKey={sourceKey}
          sourceTitle={sourceTitle ?? sourceKey}
          sourcePath={sourcePath}
          target={selectionTarget}
        />
      ) : null}
      <div className="min-h-full bg-background p-4">
        <MessageResponse
          className="min-w-0 break-words"
          workspacePath={workspacePath}
          relativeLinkBaseDirectory={relativeLinkBaseDirectory}
          theme={theme}
          codePreviewSettings={codePreviewSettings}
          onOpenExternalUrl={onOpenBrowserUrl}
        >
          {content}
        </MessageResponse>
      </div>
      {footer}
    </div>
  );
}
