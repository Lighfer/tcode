import type { PointerEvent, RefObject } from "react";
import { ChevronRightIcon, MessageSquarePlus, MinusIcon, PencilIcon, PlusIcon } from "lucide-react";
import { Button } from "@/components/ui/button.js";
import { Input } from "@/components/ui/input.js";
import { useTCodeIntl } from "@/i18n/IntlProvider.js";
import { AnnotationLayer } from "@/image-preview-editor/annotations.js";
import { ImageEditorToolbar } from "@/image-preview-editor/ImageEditorToolbar.js";
import type {
  Annotation,
  AnnotationTool,
  Size,
  Transform,
} from "@/image-preview-editor/geometry.js";

/** 图片预览主体视口与 SVG 标注画布层。 */
export function ImagePreviewViewport({
  viewportRef,
  surfaceRef,
  imageRef,
  overlayRef,
  src,
  alt,
  imageTestId,
  size,
  natural,
  transform,
  cursor,
  editing,
  displayed,
  selected,
  onClose,
  onNaturalLoad,
  onPointerDown,
  onPointerMove,
  onPointerEnd,
}: {
  viewportRef: RefObject<HTMLDivElement | null>;
  surfaceRef: RefObject<HTMLDivElement | null>;
  imageRef: RefObject<HTMLImageElement | null>;
  overlayRef: RefObject<SVGSVGElement | null>;
  src: string;
  alt: string;
  imageTestId?: string;
  size: Size;
  natural: Size;
  transform: Transform;
  cursor: string;
  editing: boolean;
  displayed: Annotation[];
  selected: string | null;
  onClose: () => void;
  onNaturalLoad: (nextNatural: Size) => void;
  onPointerDown: (event: PointerEvent<HTMLDivElement>) => void;
  onPointerMove: (event: PointerEvent<HTMLDivElement>) => void;
  onPointerEnd: (event: PointerEvent<HTMLDivElement>) => void;
}) {
  return (
    <div
      tabIndex={0}
      aria-label={alt}
      onKeyDown={(event) => {
        if (event.key !== "ContextMenu" && !(event.shiftKey && event.key === "F10")) return;
        event.preventDefault();
        const rect = event.currentTarget.getBoundingClientRect();
        event.currentTarget.dispatchEvent(
          new MouseEvent("contextmenu", {
            bubbles: true,
            cancelable: true,
            clientX: rect.left + rect.width / 2,
            clientY: rect.top + rect.height / 2,
          }),
        );
      }}
      className="absolute inset-x-14 bottom-24 top-20 overflow-hidden sm:inset-x-16"
      data-image-preview-viewport=""
      ref={viewportRef}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        data-image-preview-surface=""
        ref={surfaceRef}
        className="absolute left-1/2 top-1/2 touch-none select-none"
        onClick={(event) => event.stopPropagation()}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        onLostPointerCapture={onPointerEnd}
        style={{
          width: size.width,
          height: size.height,
          cursor,
          transform: `translate(-50%, -50%) translate(${transform.offset.x}px, ${transform.offset.y}px) scale(${transform.scale})`,
        }}
      >
        <img
          alt={alt}
          src={src}
          ref={imageRef}
          data-testid={imageTestId}
          draggable={false}
          className="size-full rounded-xl object-contain"
          onLoad={(event) =>
            onNaturalLoad({
              width: event.currentTarget.naturalWidth,
              height: event.currentTarget.naturalHeight,
            })
          }
        />
        <svg
          ref={overlayRef}
          className={`pointer-events-none absolute inset-0 size-full overflow-hidden text-foreground ${editing ? "" : "[&_*]:pointer-events-none!"}`}
          viewBox={`0 0 ${natural.width || 1} ${natural.height || 1}`}
          xmlns="http://www.w3.org/2000/svg"
        >
          <AnnotationLayer annotations={displayed} selected={selected} />
        </svg>
      </div>
    </div>
  );
}

/** 图片预览顶部缩放控件。 */
export function ImagePreviewZoomControls({
  scale,
  disabled,
  onZoom,
  onReset,
}: {
  scale: number;
  disabled: boolean;
  onZoom: (nextScale: number) => void;
  onReset: () => void;
}) {
  const { intl } = useTCodeIntl();
  return (
    <>
      <Button
        aria-label={intl.formatMessage({ id: "markdownImage.zoomOut" })}
        disabled={disabled || scale <= 0.5}
        onClick={() => onZoom(scale - 0.5)}
        size="icon-sm"
        variant="ghost"
        className="rounded-full"
      >
        <MinusIcon />
      </Button>
      <button
        type="button"
        title={intl.formatMessage({ id: "preview.image.resetZoom" })}
        onClick={onReset}
        className="min-w-10 text-center text-ui-sm"
      >
        {Math.round(scale * 100)}%
      </button>
      <Button
        aria-label={intl.formatMessage({ id: "markdownImage.zoomIn" })}
        disabled={disabled || scale >= 3}
        onClick={() => onZoom(scale + 0.5)}
        size="icon-sm"
        variant="ghost"
        className="rounded-full"
      >
        <PlusIcon />
      </Button>
    </>
  );
}

/** 图片预览辅助浮层：文本批注输入框、右侧折叠绘图工具栏和图形下方添加按钮。 */
export function ImagePreviewOverlayControls({
  textDraft,
  onTextChange,
  onTextCommit,
  onTextCancel,
  editing,
  onToggleEditing,
  tool,
  onTool,
  color,
  onColor,
  undo,
  redo,
  canUndo,
  canRedo,
  imageWidth,
  hasNaturalSize,
  disabled,
  dirty,
  addButtonRef,
  addPosition,
  onSave,
}: {
  textDraft: Annotation | null;
  onTextChange: (value: string) => void;
  onTextCommit: () => void;
  onTextCancel: () => void;
  editing: boolean;
  onToggleEditing: () => void;
  tool: AnnotationTool;
  onTool: (value: AnnotationTool) => void;
  color: string;
  onColor: (value: string) => void;
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  imageWidth: number;
  hasNaturalSize: boolean;
  disabled: boolean;
  dirty: boolean;
  addButtonRef: RefObject<HTMLButtonElement | null>;
  addPosition: { left: number; top: number } | null;
  onSave: () => void;
}) {
  const { intl } = useTCodeIntl();
  return (
    <>
      {textDraft ? (
        <div
          className="absolute left-1/2 top-20 z-30 flex max-w-full -translate-x-1/2 gap-1 rounded-xl border border-popover-border bg-popover p-2"
          onKeyDown={(event) => event.stopPropagation()}
        >
          <Input
            autoFocus
            aria-label={intl.formatMessage({ id: "imageEditor.textValue" })}
            value={textDraft.text}
            disabled={disabled}
            className="w-48 text-mobile-input-safe sm:text-ui-base"
            onChange={(event) => onTextChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                event.preventDefault();
                onTextCommit();
              }
              if (event.key === "Escape") {
                event.preventDefault();
                onTextCancel();
              }
            }}
          />
          <Button onClick={onTextCommit} disabled={disabled}>
            {intl.formatMessage({ id: "imageEditor.applyText" })}
          </Button>
        </div>
      ) : null}
      {/* 侧边轨道预留图片外边距，收起只保留小入口；窄屏竖向滚动不遮挡顶部操作。 */}
      <div
        data-image-preview-drawing-rail=""
        className="absolute top-1/2 z-20 flex max-h-[calc(100%-10rem)] -translate-y-1/2 flex-col items-center gap-1 rounded-xl border border-popover-border bg-popover p-1 shadow-md"
        style={{ right: `max(0.5rem, calc(50% - ${imageWidth / 2}px - 3.25rem))` }}
      >
        <div className="shrink-0">
          <Button
            variant="ghost"
            size="icon-lg"
            title={intl.formatMessage({ id: "preview.image.annotate" })}
            aria-label={intl.formatMessage({ id: "preview.image.annotate" })}
            aria-expanded={editing}
            data-image-preview-annotate=""
            aria-pressed={editing}
            disabled={disabled}
            onClick={onToggleEditing}
          >
            {editing ? <ChevronRightIcon /> : <PencilIcon />}
          </Button>
        </div>
        {editing ? (
          <ImageEditorToolbar
            tool={tool}
            onTool={onTool}
            color={color}
            onColor={onColor}
            undo={undo}
            redo={redo}
            canUndo={canUndo}
            canRedo={canRedo}
            disabled={disabled || !hasNaturalSize}
          />
        ) : null}
      </div>
      {dirty ? (
        <div
          className="absolute z-20 -translate-x-1/2"
          style={{ ...addPosition, visibility: addPosition ? "visible" : "hidden" }}
        >
          <Button
            ref={addButtonRef}
            data-image-preview-save=""
            variant="outline"
            size="lg"
            className="h-9 gap-2 whitespace-nowrap rounded-lg border-popover-border bg-popover px-4 text-ui-base font-medium text-foreground shadow-md hover:bg-menu-hover"
            disabled={disabled}
            onClick={onSave}
          >
            <MessageSquarePlus className="size-4" />
            {intl.formatMessage({ id: "workspaceFileTree.addToChat" })}
          </Button>
        </div>
      ) : null}
    </>
  );
}
