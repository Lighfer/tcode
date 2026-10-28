export interface ImageTransform {
  scale: number;
  x: number;
  y: number;
}
export interface ImageViewportSize {
  width: number;
  height: number;
}
export const MIN_IMAGE_PREVIEW_SCALE = 0.1;
export const MAX_IMAGE_PREVIEW_SCALE = 8;
export const INITIAL_IMAGE_TRANSFORM: ImageTransform = { scale: 1, x: 0, y: 0 };
const VISIBLE_IMAGE_EDGE = 32;
const WHEEL_LINE_PIXELS = 16;

export function normalizeImageWheelDelta(
  delta: number,
  mode: number,
  viewportHeight: number,
): number {
  return delta * (mode === 1 ? WHEEL_LINE_PIXELS : mode === 2 ? viewportHeight : 1);
}

export function zoomImageTransform(
  current: ImageTransform,
  targetScale: number,
  anchor: { x: number; y: number },
): ImageTransform {
  const scale = Math.min(MAX_IMAGE_PREVIEW_SCALE, Math.max(MIN_IMAGE_PREVIEW_SCALE, targetScale));
  const ratio = scale / current.scale;
  return {
    scale,
    x: anchor.x - (anchor.x - current.x) * ratio,
    y: anchor.y - (anchor.y - current.y) * ratio,
  };
}

export function clampImageTransform(
  transform: ImageTransform,
  image: ImageViewportSize,
  viewport: ImageViewportSize,
): ImageTransform {
  const limit = (size: number, view: number) => {
    const scaled = size * transform.scale;
    return Math.max(0, (view + scaled) / 2 - Math.min(VISIBLE_IMAGE_EDGE, scaled / 2));
  };
  const maxX = limit(image.width, viewport.width);
  const maxY = limit(image.height, viewport.height);
  return {
    ...transform,
    x: Math.max(-maxX, Math.min(maxX, transform.x)),
    y: Math.max(-maxY, Math.min(maxY, transform.y)),
  };
}
