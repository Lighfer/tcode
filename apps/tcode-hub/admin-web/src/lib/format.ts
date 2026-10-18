const BYTE_UNITS = ["B", "KB", "MB", "GB", "TB"] as const;

/** 以 1024 进位显示字节数，小于 10 的数值保留一位小数。 */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "-";
  let value = bytes;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < BYTE_UNITS.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  const digits = unitIndex === 0 || value >= 10 ? 0 : 1;
  return `${value.toFixed(digits)} ${BYTE_UNITS[unitIndex]}`;
}

/** 把秒数换算成「3d 4h 5m」形式。 */
export function formatDuration(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds < 0) return "-";
  const seconds = Math.floor(totalSeconds);
  const days = Math.floor(seconds / 86_400);
  const hours = Math.floor((seconds % 86_400) / 3_600);
  const minutes = Math.floor((seconds % 3_600) / 60);
  if (days > 0) return `${days}d ${hours}h ${minutes}m`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m ${seconds % 60}s`;
  return `${seconds}s`;
}

/** 毫秒时间戳转成本地日期时间，无效值显示为「-」。 */
export function formatDateTime(timestampMs: number): string {
  if (!Number.isFinite(timestampMs)) return "-";
  return new Date(timestampMs).toLocaleString("zh-CN", { hour12: false });
}

/** 缩短哈希等长字符串，只保留开头便于人工比对。 */
export function shortHash(hash: string, length = 12): string {
  return hash.length > length ? `${hash.slice(0, length)}…` : hash;
}

/** 从 URL 或路径中取最后一段作为文件名。 */
export function fileNameOf(path: string): string {
  const index = path.lastIndexOf("/");
  return index === -1 ? path : path.slice(index + 1);
}

const NUMBER_FORMAT = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 1 });
const COMPACT_FORMAT = new Intl.NumberFormat("zh-CN", {
  notation: "compact",
  maximumFractionDigits: 1,
});

/** 千分位分组，最多一位小数。 */
export function formatNumber(value: number): string {
  return NUMBER_FORMAT.format(value);
}

/** 图表坐标轴使用的紧凑数字（如 1.2万）。 */
export function formatCompactNumber(value: number): string {
  return COMPACT_FORMAT.format(value);
}

/** 毫秒换算为秒。 */
export function formatSeconds(milliseconds: number): string {
  return `${formatNumber(milliseconds / 1000)} 秒`;
}

/** 0 到 1 的比例显示为百分比。 */
export function formatPercent(ratio: number): string {
  return `${formatNumber(ratio * 100)}%`;
}
