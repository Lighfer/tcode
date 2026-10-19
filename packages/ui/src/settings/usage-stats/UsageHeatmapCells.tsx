import type { CSSProperties } from "react";
import type { AppUsageHeatmapCell } from "@tcode/shared";
import { ControlHintTooltip } from "@/ControlHintTooltip.js";
import { cn } from "@/components/lib/utils.js";

const HEATMAP_LEVEL_STYLES = [
  "var(--color-usage-heatmap-0)",
  "var(--color-usage-heatmap-1)",
  "var(--color-usage-heatmap-2)",
  "var(--color-usage-heatmap-3)",
  "var(--color-usage-heatmap-4)",
];

export type TokenActivityMode = "daily" | "weekly" | "cumulative";

export interface HeatmapDisplayCell {
  key: string;
  tooltipTitle?: string;
  level: AppUsageHeatmapCell["level"];
  hasUsage: boolean;
  columnHover: boolean;
}

export interface HeatmapDisplayColumn {
  key: string;
  monthDate: string;
  tooltipTitle: string | null;
  cells: HeatmapDisplayCell[];
}

function getHeatmapCellStyle(level: number): CSSProperties {
  return {
    backgroundColor: HEATMAP_LEVEL_STYLES[level] ?? HEATMAP_LEVEL_STYLES[0],
  };
}

// 格子（周 / 累计视图为整列）之间只隔 1–4px，小于 Radix 提示宽限区的覆盖范围：
// 指针离开一个格子时，宽限区会拦截相邻格子的悬停，提示就停留在上一个格子的内容上。
// 热力图提示只展示文字、不需要鼠标移入，因此这里的提示统一关闭可悬停宽限区。
export function HeatmapColumn({
  column,
  mode,
}: {
  column: HeatmapDisplayColumn;
  mode: TokenActivityMode;
}) {
  const node = (
    <div
      className={cn(
        "flex min-w-0 flex-col gap-1",
        mode !== "daily" && "group/usage-heatmap-column",
      )}
    >
      {column.cells.map((cell) => (
        <HeatmapCell key={cell.key} cell={cell} />
      ))}
    </div>
  );

  if (!column.tooltipTitle) {
    return node;
  }

  return (
    <ControlHintTooltip title={column.tooltipTitle} disableHoverableContent>
      {node}
    </ControlHintTooltip>
  );
}

function HeatmapCell({ cell }: { cell: HeatmapDisplayCell }) {
  const node = (
    <div
      className={cn(
        "aspect-square w-full min-w-0 rounded-[4px] border transition-transform hover:scale-110 hover:border-border-hover",
        cell.hasUsage ? "border-border" : "border-transparent",
        cell.columnHover && "group-hover/usage-heatmap-column:border-border-hover",
      )}
      style={getHeatmapCellStyle(cell.level)}
    />
  );

  if (cell.tooltipTitle) {
    return (
      <ControlHintTooltip title={cell.tooltipTitle} disableHoverableContent>
        {node}
      </ControlHintTooltip>
    );
  }

  return node;
}
