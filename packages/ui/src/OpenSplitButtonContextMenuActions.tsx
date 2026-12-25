import type { EditorInfo } from "@tcode/shared";
import { CopyIcon, ExternalLinkIcon, FolderOpenIcon, PanelRightIcon } from "lucide-react";
import { ContextMenuItem, ContextMenuSeparator } from "@/components/ui/context-menu.js";
import { FileApplicationChoices, FileSaveAsMenuItem } from "@/file-menu/index.js";
import type { useFileContextActions } from "@/hooks/useFileContextActions.js";
import { useTCodeIntl } from "@/i18n/IntlProvider.js";
import { getWorkspaceFileRelativePath } from "@/workspace-file-tree/model.js";
import type { OpenSplitButtonTarget } from "./OpenSplitButton.js";

export function OpenSplitButtonContextMenuActions({
  target,
  canPreview,
  canOpenApplications,
  openDefaultSupported,
  sortedEditors,
  loadingEditors,
  predictedApplicationCount,
  canReveal,
  fileManagerLabel,
  filePath,
  workspacePath,
  handlePreview,
  handleOpenExternal,
  handleOpenInEditor,
  handleOpenDefault,
  handleReveal,
  fileActions,
}: {
  target: OpenSplitButtonTarget;
  canPreview: boolean;
  canOpenApplications: boolean;
  openDefaultSupported: boolean;
  sortedEditors: readonly (EditorInfo & { isDefault?: boolean })[];
  loadingEditors: boolean;
  predictedApplicationCount?: number;
  canReveal: boolean;
  fileManagerLabel: string;
  filePath?: string;
  workspacePath?: string;
  handlePreview: () => void;
  handleOpenExternal: () => void;
  handleOpenInEditor: (editor: EditorInfo) => void;
  handleOpenDefault: () => void;
  handleReveal: () => void;
  fileActions: ReturnType<typeof useFileContextActions>;
}) {
  const { intl } = useTCodeIntl();
  return (
    <>
      <ContextMenuItem disabled={!canPreview} onSelect={handlePreview}>
        <PanelRightIcon className="size-4" />
        {intl.formatMessage({
          id: "chat.previewCards.previewInSidePane",
        })}
      </ContextMenuItem>
      {target.type === "website" ? (
        <ContextMenuItem onSelect={handleOpenExternal}>
          <ExternalLinkIcon className="size-4" />
          {intl.formatMessage({ id: "common.open" })}
        </ContextMenuItem>
      ) : canOpenApplications ? (
        <FileApplicationChoices
          variant="context"
          applications={sortedEditors}
          loading={loadingEditors}
          predictedCount={predictedApplicationCount}
          onOpenDefault={openDefaultSupported ? handleOpenDefault : undefined}
          onSelect={handleOpenInEditor}
        />
      ) : null}
      {target.type === "file" && (
        <FileSaveAsMenuItem
          variant="context"
          path={target.path}
          workspacePath={workspacePath}
          workspaceIdentity={target.previewSource?.workspaceIdentity}
          workspaceRemoteSessionId={target.previewSource?.workspaceRemoteSessionId}
        />
      )}
      <ContextMenuSeparator />
      {canReveal && (
        <ContextMenuItem onSelect={handleReveal}>
          <FolderOpenIcon className="size-4" />
          {fileManagerLabel}
        </ContextMenuItem>
      )}
      {target.type === "website" && (
        <ContextMenuItem onSelect={() => void fileActions.copyAbsolutePath({ path: target.url })}>
          <CopyIcon className="size-4" />
          {intl.formatMessage({ id: "chat.previewCards.copyLink" })}
        </ContextMenuItem>
      )}
      {filePath && (
        <>
          {workspacePath && (
            <ContextMenuItem
              onSelect={() =>
                void fileActions.copyRelativePath({
                  path: filePath,
                  relativePath: getWorkspaceFileRelativePath(workspacePath, filePath),
                })
              }
            >
              <CopyIcon className="size-4" />
              {intl.formatMessage({ id: "fileActions.copyRelativePath" })}
            </ContextMenuItem>
          )}
          <ContextMenuItem onSelect={() => void fileActions.copyAbsolutePath({ path: filePath })}>
            <CopyIcon className="size-4" />
            {intl.formatMessage({ id: "fileActions.copyAbsolutePath" })}
          </ContextMenuItem>
        </>
      )}
    </>
  );
}
