import { useLayoutEffect, useState, type RefObject } from "react";
import { exportAnnotatedImage } from "@/image-preview-editor/annotations.js";
import { captureImageComposerTarget } from "@/image-preview-editor/composerTarget.js";
import {
  updateHistory,
  type Annotation,
  type History,
  type Point,
  type Size,
  type Transform,
} from "@/image-preview-editor/geometry.js";
import { toast } from "@/components/ui/toast.js";
import { logger } from "@/logger.js";

/** 按当前可见图形的渲染包围盒定位悬浮添加按钮。 */
export function useAnnotationAddButtonPosition({
  activeDrawingId,
  viewportRef,
  overlayRef,
  addButtonRef,
  historyPresent,
  draft,
  textDraft,
  selected,
  transform,
  viewport,
  natural,
}: {
  activeDrawingId: string | undefined;
  viewportRef: RefObject<HTMLDivElement | null>;
  overlayRef: RefObject<SVGSVGElement | null>;
  addButtonRef: RefObject<HTMLButtonElement | null>;
  historyPresent: Annotation[];
  draft: Annotation | null;
  textDraft: Annotation | null;
  selected: string | null;
  transform: Transform;
  viewport: Size;
  natural: Size;
}) {
  const [addPosition, setAddPosition] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const viewportElement = viewportRef.current;
    const button = addButtonRef.current;
    const group = Array.from(overlayRef.current?.children ?? []).find(
      (element) => element.getAttribute("data-annotation-id") === activeDrawingId,
    );
    if (!viewportElement || !button || !group?.firstElementChild) return;
    // 按实际 SVG 图形包围盒定位，不能把整张图片底边当作用户刚画的圆圈底边。
    const drawing = group.firstElementChild.getBoundingClientRect();
    const bounds = viewportElement.getBoundingClientRect();
    const halfWidth = button.offsetWidth / 2;
    const left =
      viewportElement.offsetLeft +
      Math.max(
        halfWidth,
        Math.min(bounds.width - halfWidth, drawing.left + drawing.width / 2 - bounds.left),
      );
    const top =
      viewportElement.offsetTop +
      Math.max(8, Math.min(bounds.height + 12, drawing.bottom - bounds.top + 12));
    setAddPosition((previous) =>
      previous?.left === left && previous.top === top ? previous : { left, top },
    );
  }, [
    activeDrawingId,
    viewportRef,
    overlayRef,
    addButtonRef,
    historyPresent,
    draft,
    textDraft,
    selected,
    transform,
    viewport,
    natural,
  ]);
  return addPosition;
}

/** 拦截未保存标注下的预览关闭/切图并释放进行中的指针捕获。 */
export function useImagePreviewNavigationGuard({
  dirty,
  pendingExit,
  savePending,
  actionPending,
  draftRef,
  movingRef,
  pointersRef,
  surfaceRef,
  setHistory,
  clearActiveGesture,
  setPendingExit,
  onNavigationGuardChange,
}: {
  dirty: boolean;
  pendingExit: (() => void) | null;
  savePending: RefObject<boolean>;
  actionPending: RefObject<boolean>;
  draftRef: RefObject<Annotation | null>;
  movingRef: () => boolean;
  pointersRef: RefObject<Map<number, Point>>;
  surfaceRef: RefObject<HTMLDivElement | null>;
  setHistory: (updater: (current: History<Annotation>) => History<Annotation>) => void;
  clearActiveGesture: () => void;
  setPendingExit: (updater: (current: (() => void) | null) => (() => void) | null) => void;
  onNavigationGuardChange?: (guard: ((proceed: () => void) => void) | null) => void;
}) {
  useLayoutEffect(() => {
    // 编辑器是唯一修改状态持有者；所有关闭/切图入口只提交离开请求，不自行销毁草稿。
    onNavigationGuardChange?.((proceed) => {
      if (savePending.current || actionPending.current || pendingExit) return;
      if (dirty) {
        const mark = draftRef.current;
        const moving = movingRef();
        if (mark)
          setHistory((current) =>
            updateHistory(
              current,
              moving
                ? current.present.map((item) => (item.id === mark.id ? mark : item))
                : [...current.present, mark],
            ),
          );
        clearActiveGesture();
        const capturedPointers = [...pointersRef.current.keys()];
        pointersRef.current.clear();
        for (const id of capturedPointers) {
          if (surfaceRef.current?.hasPointerCapture(id)) {
            surfaceRef.current.releasePointerCapture(id);
          }
        }
        setPendingExit((current) => current ?? proceed);
      } else {
        proceed();
      }
    });
    return () => onNavigationGuardChange?.(null);
  }, [
    dirty,
    pendingExit,
    savePending,
    actionPending,
    draftRef,
    movingRef,
    pointersRef,
    surfaceRef,
    setHistory,
    clearActiveGesture,
    setPendingExit,
    onNavigationGuardChange,
  ]);
}

/** 将标注导出为 PNG 并追加到捕获的 Composer 接收方。 */
export async function saveAnnotatedPreviewToComposer({
  image,
  overlay,
  filename,
  alive,
  messages,
  onSaved,
}: {
  image: HTMLImageElement;
  overlay: SVGSVGElement;
  filename: string;
  alive: RefObject<boolean>;
  messages: {
    noComposer: string;
    addedToChat: string;
    saveFailed: string;
  };
  onSaved: () => void;
}) {
  const target = captureImageComposerTarget();
  if (!target) {
    toast(messages.noComposer);
    return;
  }
  try {
    const file = await exportAnnotatedImage(image, overlay, filename);
    if (!alive.current) return;
    if (!target.append(file)) throw new Error("Composer rejected the image");
    toast(messages.addedToChat);
    onSaved();
  } catch (error) {
    if (!alive.current) return;
    logger.warn("[ImagePreviewDialog] 标注图片保存失败", {
      error: error instanceof Error ? error.message : String(error),
    });
    toast(messages.saveFailed);
  }
}
