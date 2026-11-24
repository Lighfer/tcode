import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { Copy, Download, Ellipsis, FolderOpen, MessageSquarePlus } from "lucide-react";
import { Button } from "@/components/ui/button.js";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from "@/components/ui/context-menu.js";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu.js";
import { toast } from "@/components/ui/toast.js";
import { useOptionalPlatform } from "@/hooks/usePlatform.js";
import { useTCodeIntl } from "@/i18n/IntlProvider.js";
import { captureImageComposerTarget } from "@/image-preview-editor/composerTarget.js";
import { copyPreviewImage } from "@/lib/copyPreviewImage.js";
import { downloadImagePreview, readBoundedImageBlob } from "@/lib/imagePreviewDownload.js";
import { getContainingDirectoryPath } from "@/lib/path.js";
import { logger } from "@/logger.js";
import {
  getFileManagerLabel,
  getSystemFileLocatorEditorId,
} from "@/workspace-file-tree/helpers.js";

/** 图片预览操作栏与右键菜单：支持添加到对话、复制、在文件管理器中定位、另存及保存后默认应用打开。 */
export function ImagePreviewActions({
  children,
  zoomControls,
  src,
  alt,
  filename,
  imageRef,
  ready,
  onAdded,
  onAddEdited,
  onBusyChange,
  onDownload,
  downloading,
}: {
  children: ReactNode;
  zoomControls: ReactNode;
  src: string;
  alt: string;
  filename?: string;
  imageRef: RefObject<HTMLImageElement | null>;
  ready: boolean;
  onAdded: () => void;
  onAddEdited?: () => void;
  onBusyChange?: (busy: boolean) => void;
  onDownload: () => Promise<string | null>;
  downloading: boolean;
}) {
  const { intl } = useTCodeIntl();
  const platform = useOptionalPlatform();
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const alive = useRef(true);
  const [localPath, setLocalPath] = useState<string | null>(null);
  const native = Boolean(
    platform?.canOpenLocalFiles && platform.saveFile && platform.openExternalFile,
  );

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const run = async (action: string, task: () => Promise<void>) => {
    if (pending.current || downloading) return;
    pending.current = true;
    onBusyChange?.(true);
    setBusy(true);
    try {
      await task();
    } catch (error) {
      if (alive.current) {
        logger.warn("[ImagePreview] 图片操作失败", {
          action,
          error: error instanceof Error ? error.message : String(error),
        });
        toast(
          intl.formatMessage({
            id: action === "copy" ? "preview.image.copyFailed" : "preview.image.actionFailed",
          }),
        );
      }
    } finally {
      pending.current = false;
      if (alive.current) {
        setBusy(false);
        onBusyChange?.(false);
      }
    }
  };

  const ensureLocalPath = async () => {
    if (localPath) return localPath;
    // 对话图片只有预览字节，不能猜测宿主路径。用户明确保存后才使用返回的本机副本。
    const result = await downloadImagePreview({ src, alt, filename }, platform?.saveFile);
    if (!alive.current || result.kind !== "saved") return null;
    setLocalPath(result.path);
    return result.path;
  };

  const openDefaultExternal = () =>
    run("open", async () => {
      const path = await ensureLocalPath();
      if (!path || !alive.current) return;
      const result = await platform?.openExternalFile?.(path);
      if (!result?.success) throw new Error(result?.error || "open_failed");
    });

  const download = async () => {
    const path = await onDownload();
    // 常规下载与“保存并打开”共享同一份本机副本，避免重复保存。
    if (path && alive.current) setLocalPath(path);
  };

  const actions = [
    {
      id: "add",
      label: intl.formatMessage({ id: "workspaceFileTree.addToChat" }),
      Icon: MessageSquarePlus,
      disabled: !ready,
      select: () => {
        if (onAddEdited) {
          onAddEdited();
          return;
        }
        // 异步读图前锁定接收方，切换会话或关闭弹层后不把附件加到另一段对话。
        const target = captureImageComposerTarget();
        if (!target) {
          toast(intl.formatMessage({ id: "imageEditor.noComposer" }));
          return;
        }
        void run("add", async () => {
          const blob = await readBoundedImageBlob(src);
          if (!alive.current) return;
          const file = new File([blob], filename || alt || "image.png", { type: blob.type });
          if (!target.append(file)) throw new Error("composer_rejected");
          onAdded();
        });
      },
    },
    {
      id: "copy",
      label: intl.formatMessage({ id: "preview.image.copy" }),
      Icon: Copy,
      disabled: !ready,
      select: () =>
        void run("copy", async () => {
          if (!imageRef.current) return;
          await copyPreviewImage(imageRef.current);
          if (alive.current) toast(intl.formatMessage({ id: "preview.image.copied" }));
        }),
    },
    ...(native
      ? [
          {
            id: "reveal",
            label: getFileManagerLabel(intl),
            Icon: FolderOpen,
            disabled: !ready,
            select: () =>
              void run("reveal", async () => {
                const path = await ensureLocalPath();
                if (!path || !platform || !alive.current) return;
                const locator = getSystemFileLocatorEditorId();
                const result = locator
                  ? await platform.openInEditor(locator, path, { pathKind: "file" })
                  : await platform.openInFileManager(getContainingDirectoryPath(path) ?? path);
                if (!result.success) throw new Error(result.error || "reveal_failed");
              }),
          },
        ]
      : []),
    {
      id: "download",
      label: intl.formatMessage({ id: "markdownImage.download" }),
      Icon: Download,
      disabled: !ready,
      select: () => void download(),
    },
  ];

  const actionItems = (context: boolean) => {
    const Item = context ? ContextMenuItem : DropdownMenuItem;
    return actions.map(({ id, label, Icon, disabled, select }) => (
      <Item
        key={id}
        data-image-preview-action={id}
        disabled={disabled || busy || downloading}
        onSelect={select}
      >
        <Icon aria-hidden="true" />
        {label}
      </Item>
    ));
  };

  return (
    <>
      <ContextMenu>
        <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
        <ContextMenuContent>{actionItems(true)}</ContextMenuContent>
      </ContextMenu>
      <div className="absolute right-16 top-4 z-20 flex max-w-[calc(100%-5rem)] items-center gap-1 rounded-xl border border-popover-border bg-popover p-1.5 shadow-sm platform-mac-desktop:top-12 platform-windows-desktop:top-[calc(env(titlebar-area-height,48px)_+_0.5rem)] platform-windows-desktop:right-20 platform-linux-desktop:right-20">
        {zoomControls}
        {native ? (
          <Button
            size="sm"
            variant="ghost"
            className="shrink-0 rounded-md border border-border px-2.5"
            disabled={!ready || busy || downloading}
            onClick={() => void openDefaultExternal()}
          >
            {intl.formatMessage({
              id: localPath ? "common.open" : "preview.image.saveAndOpen",
            })}
          </Button>
        ) : null}
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={intl.formatMessage({ id: "markdownImage.download" })}
          disabled={!ready || busy || downloading}
          onClick={() => void download()}
        >
          <Download />
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={intl.formatMessage({ id: "preview.image.actions" })}
            >
              <Ellipsis />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">{actionItems(false)}</DropdownMenuContent>
        </DropdownMenu>
      </div>
    </>
  );
}
