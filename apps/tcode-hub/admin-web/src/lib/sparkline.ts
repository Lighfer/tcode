/** 迷你折线以 0 为基线按最大值缩放，起终点贴近内边距；单个值画成横贯的平线。 */
export function sparklinePath(
  values: readonly number[],
  width: number,
  height: number,
  padding = 2,
): { line: string; area: string } {
  if (values.length === 0) return { line: "", area: "" };
  const series = values.length === 1 ? [values[0] ?? 0, values[0] ?? 0] : values;
  const max = Math.max(...series);
  const innerWidth = width - padding * 2;
  const innerHeight = height - padding * 2;
  const coordinates = series.map((value, index) => {
    const x = padding + (index * innerWidth) / (series.length - 1);
    const y = height - padding - (max === 0 ? 0 : (value / max) * innerHeight);
    return `${Number(x.toFixed(1))} ${Number(y.toFixed(1))}`;
  });
  const line = coordinates.map((point, index) => `${index === 0 ? "M" : "L"}${point}`).join(" ");
  const lastX = Number((padding + innerWidth).toFixed(1));
  return { line, area: `${line} L${lastX} ${height} L${padding} ${height} Z` };
}
