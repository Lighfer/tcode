import type { ModelVersion, TerminalEntry } from "../api/types.js";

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
  /** 只看同一连接 IP 下登记了多台终端的记录。 */
  sharedIpOnly: boolean;
}
/** 是否有任何筛选条件生效，用于区分「没有数据」与「筛选后没有结果」。 */
export function hasActiveFilters(filters: TerminalFilters): boolean {
  return (
    filters.query.trim() !== "" ||
    filters.status !== "all" ||
    filters.platform !== "all" ||
    filters.architecture !== "all" ||
    filters.sharedIpOnly
  );
}
type SearchableTerminal = Pick<
  TerminalEntry,
  "id" | "platform" | "online" | "ipAddress" | "osVersion" | "architecture" | "appVersion"
>;

/** 回环地址是本机调试的连接，不代表一台具体机器，不参与同 IP 判断。 */
function isLoopbackIp(ip: string): boolean {
  return ip === "::1" || ip.startsWith("127.") || ip.startsWith("::ffff:127.");
}

/**
 * 同一连接 IP 下登记的终端数，只保留 2 台及以上的 IP；回环地址与缺失 IP 不计。
 * 同一台机器重装或使用多个配置目录会有多个安装标识；NAT 与虚拟桌面下同 IP 也可能是不同机器，
 * 因此结果只作提示，不据此合并或删除。
 */
export function sharedIpCounts(
  terminals: readonly Pick<TerminalEntry, "ipAddress">[],
): Map<string, number> {
  const counts = new Map<string, number>();
  for (const { ipAddress } of terminals) {
    if (ipAddress && !isLoopbackIp(ipAddress)) {
      counts.set(ipAddress, (counts.get(ipAddress) ?? 0) + 1);
    }
  }
  for (const [ip, count] of counts) if (count < 2) counts.delete(ip);
  return counts;
}

const NO_SHARED_IPS: ReadonlyMap<string, number> = new Map();

export function filterTerminals<T extends SearchableTerminal>(
  terminals: readonly T[],
  filters: TerminalFilters,
  ipUsers: Readonly<Record<string, readonly string[]>> = {},
  sharedIps: ReadonlyMap<string, number> = NO_SHARED_IPS,
): T[] {
  const keyword = filters.query.trim().toLowerCase();
  return terminals.filter(
    (terminal) =>
      (!filters.sharedIpOnly ||
        (terminal.ipAddress !== null && sharedIps.has(terminal.ipAddress))) &&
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

/** 终端上报的模型版本与 Hub 当前版本（实例与修订号）一致才算已同步。 */
export function isModelSynchronized(
  terminal: Pick<TerminalEntry, "modelVersion">,
  current: ModelVersion,
): boolean {
  return (
    terminal.modelVersion?.instanceId === current.instanceId &&
    terminal.modelVersion.revision === current.revision
  );
}
