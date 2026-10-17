import type { TerminalEntry } from "../api/types.js";

export const TERMINAL_PLATFORMS = {
  win32: "Windows",
  darwin: "macOS",
  linux: "Linux",
  web: "网页客户端",
} as const;
export function terminalPlatformLabel(platform: keyof typeof TERMINAL_PLATFORMS): string {
  return TERMINAL_PLATFORMS[platform];
}
export function terminalOsLabel(
  platform: keyof typeof TERMINAL_PLATFORMS,
  version: string,
): string {
  if (platform === "win32") {
    // Windows 11 仍报告 NT 10.0，必须依据构建号，不能仅比较主版本。
    const match = /\b10\.0\.(\d+)\b/u.exec(version);
    if (match) return `Windows ${Number(match[1]) >= 22000 ? "11" : "10"} · ${version}`;
  }
  return `${terminalPlatformLabel(platform)} ${version}`;
}
export interface TerminalFilters {
  query: string;
  status: string;
  platform: string;
  architecture: string;
}
type SearchableTerminal = Pick<
  TerminalEntry,
  "id" | "platform" | "online" | "ipAddress" | "osVersion" | "architecture" | "appVersion"
>;
export function filterTerminals<T extends SearchableTerminal>(
  terminals: readonly T[],
  filters: TerminalFilters,
  ipUsers: Record<string, string[]> = {},
): T[] {
  const keyword = filters.query.trim().toLowerCase();
  return terminals.filter(
    (terminal) =>
      (filters.status === "all" || terminal.online === (filters.status === "online")) &&
      (filters.platform === "all" || terminal.platform === filters.platform) &&
      (filters.architecture === "all" || terminal.architecture === filters.architecture) &&
      (!keyword ||
        [
          terminal.id,
          terminal.ipAddress ?? "",
          terminalPlatformLabel(terminal.platform),
          terminal.platform,
          terminal.osVersion,
          terminalOsLabel(terminal.platform, terminal.osVersion),
          ...(terminal.ipAddress ? (ipUsers[terminal.ipAddress] ?? []) : []),
          terminal.architecture,
          terminal.appVersion,
        ].some((value) => value.toLowerCase().includes(keyword))),
  );
}
/** 筛选只改变投影；勾选新投影不能丢掉已选择的其他终端。 */
export function selectVisibleTerminals(
  selected: readonly string[],
  visible: readonly string[],
): string[] {
  return [...new Set([...selected, ...visible])];
}
