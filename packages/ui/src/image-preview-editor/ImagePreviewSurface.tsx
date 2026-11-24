import { useEffect, useEffectEvent, useRef, useState, type PointerEvent } from "react";
import { useTCodeIntl } from "@/i18n/IntlProvider.js";
import type { ImagePreviewSurfaceProps } from "@/image-preview-editor/contract.js";
import { ImagePreviewActions } from "@/image-preview-editor/ImagePreviewActions.js";
import { ImagePreviewExitDialog } from "@/image-preview-editor/ImagePreviewExitDialog.js";
import {
  ImagePreviewOverlayControls,
  ImagePreviewViewport,
  ImagePreviewZoomControls,
} from "@/image-preview-editor/ImagePreviewOverlayControls.js";
import {
  saveAnnotatedPreviewToComposer,
  useAnnotationAddButtonPosition,
  useImagePreviewNavigationGuard,
} from "@/image-preview-editor/useImagePreviewEffects.js";
import {
  clampOffset,
  zoomAtPoint,
  updateHistory,
  undoHistory,
  redoHistory,
  type Point,
  type Annotation,
  type AnnotationTool,
  type History,
  type Transform,
} from "@/image-preview-editor/geometry.js";

type Gesture = { start: Point; transform: Transform; annotation?: Annotation; moving?: boolean };
const ZERO = { x: 0, y: 0 };
/** 预览局部持有变换与标注；保存仅向冻结的 Composer 接收方追加新 PNG，不改源图。 */
export function ImagePreviewSurface({
  src,
  alt,
  filename,
  imageTestId,
  onDownload,
  downloading,
  onSaved,
  onClose,
  onNavigationGuardChange,
}: ImagePreviewSurfaceProps) {
  const { intl } = useTCodeIntl();
  const actionPending = useRef(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [pendingExit, setPendingExit] = useState<(() => void) | null>(null);
  const [editing, setEditing] = useState(false);
  const viewportRef = useRef<HTMLDivElement>(null),
    surfaceRef = useRef<HTMLDivElement>(null);
  const imageRef = useRef<HTMLImageElement>(null),
    overlayRef = useRef<SVGSVGElement>(null);
  const addButtonRef = useRef<HTMLButtonElement>(null);
  const [viewport, setViewport] = useState({ width: 0, height: 0 });
  const [natural, setNatural] = useState({ width: 0, height: 0 });
  const [transform, setTransform] = useState<Transform>({ scale: 1, offset: ZERO });
  const [tool, setTool] = useState<AnnotationTool>("select"),
    [color, setColor] = useState("#ef4444");
  const [history, setHistory] = useState<History<Annotation>>({
    past: [],
    present: [],
    future: [],
  });
  const [draft, setDraft] = useState<Annotation | null>(null),
    [selected, setSelected] = useState<string | null>(null);
  const [textDraft, setTextDraft] = useState<Annotation | null>(null),
    [saving, setSaving] = useState(false),
    [dragging, setDragging] = useState(false);
  const gestureRef = useRef<Gesture | null>(null),
    draftRef = useRef<Annotation | null>(null);
  const pointers = useRef(new Map<number, Point>()),
    pinch = useRef<{ distance: number; transform: Transform } | null>(null);
  const savePending = useRef(false),
    alive = useRef(true);
  const fit = Math.min(
    1,
    viewport.width / (natural.width || 1),
    viewport.height / (natural.height || 1),
  );
  const size = { width: natural.width * fit, height: natural.height * fit };
  const canPan =
    size.width * transform.scale > viewport.width + 1 ||
    size.height * transform.scale > viewport.height + 1;
  const cursor =
    tool === "select"
      ? canPan
        ? dragging
          ? "grabbing"
          : "grab"
        : "default"
      : tool === "text"
        ? "text"
        : "crosshair";
  const displayed = history.present.map((a) => (draft?.id === a.id ? draft : a));
  if (draft && !history.present.some((a) => a.id === draft.id)) displayed.push(draft);
  if (textDraft?.text?.trim()) displayed.push(textDraft);
  const commit = (annotations: Annotation[]) => setHistory((h) => updateHistory(h, annotations));
  const setCurrentDraft = (value: Annotation | null) => {
    draftRef.current = value;
    setDraft(value);
  };
  const undo = () => {
    setHistory(undoHistory);
    setSelected(null);
    setTextDraft(null);
  };
  const redo = () => {
    setHistory(redoHistory);
    setSelected(null);
    setTextDraft(null);
  };
  const applyTransform = (value: Transform) =>
    setTransform({ ...value, offset: clampOffset(value.offset, value.scale, size, viewport) });
  const zoom = (scale: number, anchor: Point = ZERO) =>
    applyTransform(zoomAtPoint(transform, Math.min(3, Math.max(0.5, scale)), anchor));
  const point = (client: Point): Point => {
    const rect = surfaceRef.current!.getBoundingClientRect();
    return {
      x: Math.max(
        0,
        Math.min(natural.width, ((client.x - rect.left) / rect.width) * natural.width),
      ),
      y: Math.max(
        0,
        Math.min(natural.height, ((client.y - rect.top) / rect.height) * natural.height),
      ),
    };
  };
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const observer = new ResizeObserver(() =>
      setViewport({ width: viewport.clientWidth, height: viewport.clientHeight }),
    );
    observer.observe(viewport);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    setTransform((current) => ({
      ...current,
      offset: clampOffset(current.offset, current.scale, size, viewport),
    }));
  }, [size.width, size.height, viewport.width, viewport.height]);
  const wheel = useEffectEvent((event: WheelEvent) => {
    if (saving || actionBusy || pendingExit || gestureRef.current || !natural.width) return;
    event.preventDefault();
    const rect = viewportRef.current!.getBoundingClientRect();
    const delta =
      event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? rect.height : 1);
    zoom(transform.scale * Math.exp(-Math.max(-300, Math.min(300, delta)) * 0.002), {
      x: event.clientX - rect.left - rect.width / 2,
      y: event.clientY - rect.top - rect.height / 2,
    });
  });
  useEffect(() => {
    const viewport = viewportRef.current;
    // React 的委托 wheel 默认 passive，无法阻止页面滚动；监听仅归当前图片视口所有。
    const listener = (event: WheelEvent) => wheel(event);
    viewport?.addEventListener("wheel", listener, { passive: false });
    return () => viewport?.removeEventListener("wheel", listener);
  }, []);
  const keyboard = useEffectEvent((event: KeyboardEvent) => {
    if (
      !editing ||
      saving ||
      actionBusy ||
      pendingExit ||
      (event.target instanceof Element &&
        event.target.closest("input,textarea,[contenteditable=true]"))
    )
      return;
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") {
      event.preventDefault();
      if (event.shiftKey) redo();
      else undo();
    } else if (selected && (event.key === "Delete" || event.key === "Backspace")) {
      event.preventDefault();
      commit(history.present.filter((a) => a.id !== selected));
      setSelected(null);
    }
  });
  useEffect(() => {
    const listener = (e: KeyboardEvent) => keyboard(e);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);
  const pointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (saving || actionBusy || pendingExit || event.button !== 0 || !natural.width) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    const client = { x: event.clientX, y: event.clientY };
    pointers.current.set(event.pointerId, client);
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinch.current = { distance: Math.hypot(b!.x - a!.x, b!.y - a!.y), transform };
      setCurrentDraft(null);
      gestureRef.current = null;
      return;
    }
    const start = point(client);
    const id = (event.target as Element)
      .closest("[data-annotation-id]")
      ?.getAttribute("data-annotation-id");
    // 收起标注后只允许预览拖动，不再命中历史标注；隐藏工具栏不能留下隐形编辑入口。
    const annotation = editing ? history.present.find((a) => a.id === id) : undefined;
    if (tool === "text") {
      if (textDraft?.text?.trim()) commit([...history.present, textDraft]);
      setTextDraft({
        id: crypto.randomUUID(),
        tool: "text",
        color,
        width: Math.max(2, 4 / fit),
        points: [start],
        text: "",
      });
      return;
    }
    if (tool === "select") {
      setSelected(annotation?.id ?? null);
      setDragging(Boolean(annotation || canPan));
      gestureRef.current = {
        start: annotation ? start : client,
        transform,
        annotation,
        moving: Boolean(annotation),
      };
      return;
    }
    const mark: Annotation = {
      id: crypto.randomUUID(),
      tool,
      color,
      width: Math.max(2, 3 / fit),
      points: [start],
    };
    gestureRef.current = { start, transform, annotation: mark };
    setCurrentDraft(mark);
  };
  const pointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!pointers.current.has(event.pointerId)) return;
    const client = { x: event.clientX, y: event.clientY };
    pointers.current.set(event.pointerId, client);
    if (pinch.current && pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()];
      const scale = Math.min(
        3,
        Math.max(
          0.5,
          (pinch.current.transform.scale * Math.hypot(b!.x - a!.x, b!.y - a!.y)) /
            (pinch.current.distance || 1),
        ),
      );
      applyTransform({ ...pinch.current.transform, scale });
      return;
    }
    const gesture = gestureRef.current;
    if (!gesture) return;
    if (!gesture.annotation) {
      if (canPan)
        applyTransform({
          ...transform,
          offset: {
            x: gesture.transform.offset.x + client.x - gesture.start.x,
            y: gesture.transform.offset.y + client.y - gesture.start.y,
          },
        });
      return;
    }
    const current = point(client),
      mark = gesture.annotation;
    if (gesture.moving) {
      setCurrentDraft({
        ...mark,
        points: mark.points.map((p) => ({
          x: p.x + current.x - gesture.start.x,
          y: p.y + current.y - gesture.start.y,
        })),
      });
      return;
    }
    setCurrentDraft({
      ...mark,
      points:
        mark.tool === "pen"
          ? [...(draftRef.current?.points ?? mark.points), current]
          : [gesture.start, current],
    });
  };
  const pointerEnd = (event: PointerEvent<HTMLDivElement>) => {
    if (!pointers.current.has(event.pointerId)) return;
    pointers.current.delete(event.pointerId);
    if (event.currentTarget.hasPointerCapture(event.pointerId))
      event.currentTarget.releasePointerCapture(event.pointerId);
    const mark = draftRef.current;
    // 原生取色器关闭后，松手可能先发 lostpointercapture 再发 pointerup；
    // buttons=0 表示已松手，仍需提交笔画，否则完整笔画会被误当取消而丢失。
    // 真正的 cancel / 按住时失去捕获仍丢弃草稿，后续重复结束事件由 pointer 集合过滤。
    const completed =
      event.type === "pointerup" || (event.type === "lostpointercapture" && event.buttons === 0);
    if (completed && mark)
      commit(
        gestureRef.current?.moving
          ? history.present.map((a) => (a.id === mark.id ? mark : a))
          : [...history.present, mark],
      );
    setCurrentDraft(null);
    gestureRef.current = null;
    pinch.current = null;
    setDragging(false);
  };
  const dirty = displayed.length > 0;
  const activeDrawingId = textDraft?.text?.trim()
    ? textDraft.id
    : (draft?.id ?? displayed.find((item) => item.id === selected)?.id ?? displayed.at(-1)?.id);
  const addPosition = useAnnotationAddButtonPosition({
    activeDrawingId,
    viewportRef,
    overlayRef,
    addButtonRef,
    historyPresent: history.present,
    draft,
    textDraft,
    selected,
    transform,
    viewport,
    natural,
  });
  useImagePreviewNavigationGuard({
    dirty,
    pendingExit,
    savePending,
    actionPending,
    draftRef,
    movingRef: () => Boolean(gestureRef.current?.moving),
    pointersRef: pointers,
    surfaceRef,
    setHistory,
    clearActiveGesture: () => {
      setCurrentDraft(null);
      gestureRef.current = null;
      pinch.current = null;
      setDragging(false);
    },
    setPendingExit,
    onNavigationGuardChange,
  });
  const save = async () => {
    if (savePending.current || !imageRef.current || !overlayRef.current) return;
    savePending.current = true;
    setSaving(true);
    try {
      await saveAnnotatedPreviewToComposer({
        image: imageRef.current,
        overlay: overlayRef.current,
        filename: filename || alt,
        alive,
        messages: {
          noComposer: intl.formatMessage({ id: "imageEditor.noComposer" }),
          addedToChat: intl.formatMessage({ id: "imageEditor.addedToChat" }),
          saveFailed: intl.formatMessage({ id: "imageEditor.saveFailed" }),
        },
        onSaved,
      });
    } finally {
      savePending.current = false;
      if (alive.current) setSaving(false);
    }
  };
  return (
    <>
      <ImagePreviewActions
        src={src}
        alt={alt}
        filename={filename}
        imageRef={imageRef}
        ready={!saving && natural.width > 0}
        onAdded={onSaved}
        onBusyChange={(busy) => {
          actionPending.current = busy;
          setActionBusy(busy);
        }}
        onAddEdited={dirty ? () => void save() : undefined}
        onDownload={onDownload}
        downloading={downloading}
        zoomControls={
          <ImagePreviewZoomControls
            scale={transform.scale}
            disabled={actionBusy || saving}
            onZoom={(next) => zoom(next)}
            onReset={() => setTransform({ scale: 1, offset: ZERO })}
          />
        }
      >
        <ImagePreviewViewport
          viewportRef={viewportRef}
          surfaceRef={surfaceRef}
          imageRef={imageRef}
          overlayRef={overlayRef}
          src={src}
          alt={alt}
          imageTestId={imageTestId}
          size={size}
          natural={natural}
          transform={transform}
          cursor={cursor}
          editing={editing}
          displayed={displayed}
          selected={selected}
          onClose={onClose}
          onNaturalLoad={setNatural}
          onPointerDown={pointerDown}
          onPointerMove={pointerMove}
          onPointerEnd={pointerEnd}
        />
      </ImagePreviewActions>
      <ImagePreviewOverlayControls
        textDraft={textDraft}
        onTextChange={(value) =>
          setTextDraft((current) => (current ? { ...current, text: value } : null))
        }
        onTextCommit={() => {
          if (textDraft?.text?.trim()) commit([...history.present, textDraft]);
          setTextDraft(null);
        }}
        onTextCancel={() => setTextDraft(null)}
        editing={editing}
        onToggleEditing={() => {
          setEditing(!editing);
          setTool("select");
          setSelected(null);
          if (textDraft?.text?.trim()) commit([...history.present, textDraft]);
          setTextDraft(null);
        }}
        tool={tool}
        onTool={(value) => {
          setTool(value);
          setSelected(null);
          if (textDraft?.text?.trim()) commit([...history.present, textDraft]);
          setTextDraft(null);
        }}
        color={color}
        onColor={setColor}
        undo={undo}
        redo={redo}
        canUndo={history.past.length > 0}
        canRedo={history.future.length > 0}
        imageWidth={size.width}
        hasNaturalSize={natural.width > 0}
        disabled={actionBusy || saving}
        dirty={dirty}
        addButtonRef={addButtonRef}
        addPosition={addPosition}
        onSave={() => void save()}
      />
      <ImagePreviewExitDialog
        pendingExit={pendingExit}
        saving={saving}
        onCancel={() => setPendingExit(null)}
        onDiscard={(proceed) => {
          setPendingExit(null);
          proceed();
        }}
        onSave={() => void save()}
      />
    </>
  );
}
