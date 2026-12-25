import type { EditorInfo } from "@tcode/shared";
import { CopyIcon, ExternalLinkIcon, FolderOpenIcon } from "lucide-react";
import { DropdownMenuItem, DropdownMenuSeparator } from "@/components/ui/dropdown-menu.js";
import { FileApplicationChoices, FileSaveAsMenuItem } from "@/file-menu/index.js";
import { useFileContextActions } from "@/hooks/useFileContextActions.js";
import { useTCodeIntl } from "@/i18n/IntlProvider.js";
import { getWorkspaceFileRelativePath } from "@/workspace-file-tree/model.js";
import type { OpenSplitButtonTarget } from "./OpenSplitButton.js";

// 下拉保持紧凑的平铺应用列表，保存副本与路径动作都可以直接发现。
export function OpenSplitButtonDropdownActions({
  target,
  sortedEditors,
  loadingEditors,
  predictedApplicationCount,
  handleOpenExternal,
  handleOpenInEditor,
  handleOpenDefault,
  canOpenWith,
  reveal,
}: {
  target: OpenSplitButtonTarget;
  sortedEditors: readonly (EditorInfo & { isDefault?: boolean })[];
  loadingEditors: boolean;
  predictedApplicationCount?: number;
  handleOpenExternal: () => void;
  handleOpenInEditor: (editor: EditorInfo) => void;
  handleOpenDefault?: () => void;
  canOpenWith: boolean;
  reveal?: { label: string; onSelect: () => void };
}) {
  const { intl } = useTCodeIntl();
  const fileActions = useFileContextActions();
  const revealItem = reveal ? (
    <DropdownMenuItem onSelect={reveal.onSelect}>
      <FolderOpenIcon className="size-4" />
      {reveal.label}
    </DropdownMenuItem>
  ) : null;
  return (
    <>
      {target.type === "website" ? (
        <>
          <DropdownMenuItem onSelect={handleOpenExternal}>
            <ExternalLinkIcon className="size-4" />
            <span>
              {intl.formatMessage({
                id: "chat.previewCards.openExternal",
              })}
            </span>
          </DropdownMenuItem>
          {revealItem}
        </>
      ) : (
        <>
          {(handleOpenDefault || canOpenWith) && (
            <FileApplicationChoices
              applications={sortedEditors}
              loading={loadingEditors}
              predictedCount={predictedApplicationCount}
              onOpenDefault={handleOpenDefault}
              onSelect={handleOpenInEditor}
            />
          )}
          {(handleOpenDefault || canOpenWith) && <DropdownMenuSeparator />}
          {revealItem}
          <FileSaveAsMenuItem path={target.path} {...target.previewSource} />
          <DropdownMenuItem
            onSelect={() => void fileActions.copyAbsolutePath({ path: target.path })}
          >
            <CopyIcon className="size-4" />
            {intl.formatMessage({ id: "fileActions.copyAbsolutePath" })}
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={() =>
              void fileActions.copyRelativePath({
                path: target.path,
                relativePath: target.previewSource?.workspacePath
                  ? getWorkspaceFileRelativePath(target.previewSource.workspacePath, target.path)
                  : target.label,
              })
            }
          >
            <CopyIcon className="size-4" />
            {intl.formatMessage({ id: "fileActions.copyRelativePath" })}
          </DropdownMenuItem>
        </>
      )}
    </>
  );
}
