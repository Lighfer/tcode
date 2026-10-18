import { sparklinePath } from "../lib/sparkline.js";

const WIDTH = 96;
const HEIGHT = 32;

/**
 * 迷你趋势线：只表达走势，不带坐标轴；精确数值由所在卡片的文字给出，所以对读屏隐藏。
 * 宽度在容器允许的范围内伸缩（线宽保持不变）；数字较长放不下时由容器换到下一行，不会被挤出卡片。
 */
export function Sparkline({ values }: { values: readonly number[] }) {
  const { line, area } = sparklinePath(values, WIDTH, HEIGHT);
  if (line === "") return null;
  return (
    <svg
      className="sparkline"
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      preserveAspectRatio="none"
      aria-hidden
      focusable="false"
    >
      <path className="sparkline__area" d={area} />
      <path className="sparkline__line" d={line} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
