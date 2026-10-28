import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent,
  type RefObject,
} from "react";
import {
  clampImageTransform,
  INITIAL_IMAGE_TRANSFORM,
  normalizeImageWheelDelta,
  zoomImageTransform,
  type ImageTransform,
} from "@/lib/imagePreviewTransform.js";

const WHEEL_ZOOM_SENSITIVITY = 0.002;
const BUTTON_ZOOM_FACTOR = 1.25;

/** 图片字节和文件动作不参与变换；这里只拥有当前视口的局部显示状态。 */
export function useImagePreviewTransform(
  imageRef: RefObject<HTMLImageElement | null>,
  sourceKey: string,
) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const [transform, setTransform] = useState(INITIAL_IMAGE_TRANSFORM);
  const current = useRef(transform);
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{
    pointerId: number;
    x: number;
    y: number;
    transform: ImageTransform;
  } | null>(null);
  const constrain = useCallback(
    (next: ImageTransform) => {
      const image = imageRef.current;
      const viewport = viewportRef.current;
      if (!image || !viewport || !image.naturalWidth || !image.naturalHeight)
        return INITIAL_IMAGE_TRANSFORM;
      if (
        !viewport.clientWidth ||
        !viewport.clientHeight ||
        !image.offsetWidth ||
        !image.offsetHeight
      )
        return current.current;
      // object-contain 的 DOM 盒子可能大于真实图像，边界以绘制尺寸计算。
      const fit = Math.min(
        image.offsetWidth / image.naturalWidth,
        image.offsetHeight / image.naturalHeight,
      );
      return clampImageTransform(
        next,
        { width: image.naturalWidth * fit, height: image.naturalHeight * fit },
        { width: viewport.clientWidth, height: viewport.clientHeight },
      );
    },
    [imageRef],
  );
  const update = useCallback(
    (next: ImageTransform) => {
      current.current = constrain(next);
      setTransform(current.current);
    },
    [constrain],
  );
  const endDrag = useCallback(() => {
    const active = drag.current;
    drag.current = null;
    if (active && viewportRef.current?.hasPointerCapture(active.pointerId))
      viewportRef.current.releasePointerCapture(active.pointerId);
    setDragging(false);
  }, []);
  const reset = useCallback(() => {
    endDrag();
    current.current = INITIAL_IMAGE_TRANSFORM;
    setTransform(INITIAL_IMAGE_TRANSFORM);
  }, [endDrag]);
  useLayoutEffect(reset, [sourceKey, reset]);
  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const wheel = (event: WheelEvent) => {
      if (!imageRef.current?.naturalWidth) return;
      event.preventDefault();
      event.stopPropagation();
      const bounds = viewport.getBoundingClientRect();
      const delta = normalizeImageWheelDelta(event.deltaY, event.deltaMode, viewport.clientHeight);
      update(
        zoomImageTransform(
          current.current,
          current.current.scale * Math.exp(-delta * WHEEL_ZOOM_SENSITIVITY),
          {
            x: event.clientX - bounds.left - bounds.width / 2,
            y: event.clientY - bounds.top - bounds.height / 2,
          },
        ),
      );
    };
    // React 委托 wheel 在 Chromium 为 passive，必须在本视口注册才能阻止外层滚动。
    viewport.addEventListener("wheel", wheel, { passive: false });
    const observer = new ResizeObserver(() => update(current.current));
    observer.observe(viewport);
    window.addEventListener("blur", endDrag);
    return () => {
      viewport.removeEventListener("wheel", wheel);
      observer.disconnect();
      window.removeEventListener("blur", endDrag);
      endDrag();
    };
  }, [imageRef, update, endDrag]);
  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (
      event.button !== 0 ||
      !imageRef.current?.naturalWidth ||
      drag.current ||
      (event.target as Element).closest("button,[role=menuitem]")
    )
      return;
    event.preventDefault();
    event.currentTarget.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      transform: current.current,
    };
    setDragging(true);
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const active = drag.current;
    if (!active || active.pointerId !== event.pointerId) return;
    update({
      ...active.transform,
      x: active.transform.x + event.clientX - active.x,
      y: active.transform.y + event.clientY - active.y,
    });
  };
  const onPointerEnd = (event: PointerEvent<HTMLDivElement>) => {
    if (drag.current?.pointerId === event.pointerId) endDrag();
  };
  const zoom = (direction: -1 | 1) =>
    update(
      zoomImageTransform(current.current, current.current.scale * BUTTON_ZOOM_FACTOR ** direction, {
        x: 0,
        y: 0,
      }),
    );
  return {
    viewportRef,
    transform,
    dragging,
    reset,
    zoom,
    onPointerDown,
    onPointerMove,
    onPointerUp: onPointerEnd,
    onPointerCancel: onPointerEnd,
    onLostPointerCapture: onPointerEnd,
  };
}
