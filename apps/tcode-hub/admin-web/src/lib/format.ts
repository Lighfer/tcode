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

/** 把秒数换算成「3d 4h 5m」形式，所有语言共用同一种写法。 */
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
export function formatDateTime(timestampMs: number, locale: string): string {
  if (!Number.isFinite(timestampMs)) return "-";
  return new Date(timestampMs).toLocaleString(locale, { hour12: false });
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

/** 用占位符 `{name}` 替换模板中的变量，缺失的变量原样保留。 */
export function interpolate(
  template: string,
  params: Readonly<Record<string, string | number>> | undefined,
): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in params ? String(params[name]) : match,
  );
}
