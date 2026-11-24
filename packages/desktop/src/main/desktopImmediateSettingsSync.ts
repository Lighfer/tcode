import { appSettingsPatchSchema, formatZodError, type AppSettings } from "@tcode/shared";

export const NETWORK_POLICY_SETTINGS_KEYS = [
  "httpProxy",
  "httpProxyNoProxy",
  "httpProxyCaCertPath",
  "embeddedBrowserAllowInsecureCertificates",
] as const;

const CLEARABLE_NETWORK_STRING_KEYS = [
  "httpProxy",
  "httpProxyNoProxy",
  "httpProxyCaCertPath",
] as const;

export type ImmediateSyncAppSettingsPatch = Pick<
  Partial<AppSettings>,
  | "closeToTrayOnWindows"
  | "keepAwakeWhileRunning"
  | "receivePreviewUpdates"
  | "shortcutBindings"
  | "httpProxy"
  | "httpProxyNoProxy"
  | "httpProxyCaCertPath"
  | "embeddedBrowserAllowInsecureCertificates"
>;

export interface ImmediateSettingsSyncLogger {
  info: (...args: unknown[]) => void;
  warn: (...args: unknown[]) => void;
}

/**
 * 判断设置补丁中是否包含需要立即刷新 Chromium Session 代理或证书策略的字段。
 * 使用 OwnProperty 检查，以便显式清空字段（值设为 undefined 或空串）时仍能触发刷新。
 */
export function hasNetworkPolicySettingsPatch(patch: Partial<AppSettings>): boolean {
  return NETWORK_POLICY_SETTINGS_KEYS.some((key) => Object.hasOwn(patch, key));
}

/**
 * 校验并归一 renderer 通过 `PlatformChannels.SyncAppSettings` 发来的增量补丁。
 *
 * 设置页清空 `httpProxy` / `httpProxyNoProxy` / `httpProxyCaCertPath` 时会传空字符串哨兵，
 * 共享 `appSettingsPatchSchema` 对它们使用了 `nonEmptyStringSchema.optional()`；
 * 这里只把这 3 个字段的空字符串安全归一为显式 `undefined` 键，其余字段仍严格走 Zod 校验。
 */
const IMMEDIATE_SYNC_KEYS = [
  "closeToTrayOnWindows",
  "keepAwakeWhileRunning",
  "receivePreviewUpdates",
  "shortcutBindings",
  "httpProxy",
  "httpProxyNoProxy",
  "httpProxyCaCertPath",
  "embeddedBrowserAllowInsecureCertificates",
] as const;

function copyOwnImmediateField<K extends (typeof IMMEDIATE_SYNC_KEYS)[number]>(
  target: ImmediateSyncAppSettingsPatch,
  source: ImmediateSyncAppSettingsPatch,
  key: K,
): void {
  if (Object.hasOwn(source, key)) {
    target[key] = source[key];
  }
}

export function parseImmediateAppSettingsSyncPayload(
  payload: unknown,
): { ok: true; data: ImmediateSyncAppSettingsPatch } | { ok: false; reason: string } {
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
    return { ok: false, reason: "expected plain object payload" };
  }

  const candidate: Record<string, unknown> = { ...(payload as Record<string, unknown>) };
  const clearedKeys: Array<(typeof CLEARABLE_NETWORK_STRING_KEYS)[number]> = [];

  for (const key of CLEARABLE_NETWORK_STRING_KEYS) {
    if (!Object.hasOwn(candidate, key)) {
      continue;
    }
    const rawValue = candidate[key];
    if (typeof rawValue === "string" && rawValue.trim().length === 0) {
      clearedKeys.push(key);
      candidate[key] = undefined;
    }
  }

  const result = appSettingsPatchSchema.safeParse(candidate);
  if (!result.success) {
    return { ok: false, reason: formatZodError(result.error) };
  }

  const data: ImmediateSyncAppSettingsPatch = {};
  for (const key of IMMEDIATE_SYNC_KEYS) {
    copyOwnImmediateField(data, result.data, key);
  }
  for (const key of clearedKeys) {
    data[key] = undefined;
  }

  return { ok: true, data };
}

/**
 * 创建设置页网络/证书项即时刷新调度器。
 * 连续多次保存时通过 Promise 链串行化，每轮执行前重新读取最新完整设置，避免乱序覆盖。
 */
export function createImmediateNetworkPolicyRefresher(deps: {
  readSettings: () => Promise<Partial<AppSettings>>;
  applyPolicies: (settings: Partial<AppSettings>) => Promise<void>;
  logger: ImmediateSettingsSyncLogger;
}): {
  scheduleRefresh: (patch: Partial<AppSettings>) => Promise<boolean>;
} {
  let refreshQueue: Promise<void> = Promise.resolve();

  return {
    scheduleRefresh(patch: Partial<AppSettings>): Promise<boolean> {
      if (!hasNetworkPolicySettingsPatch(patch)) {
        return Promise.resolve(false);
      }

      const task = refreshQueue.then(async () => {
        try {
          const nextSettings = await deps.readSettings();
          await deps.applyPolicies(nextSettings);
          // 扩展进程与已启动 Agent 子进程在 fork/spawn 时读取环境变量，运行时热更新仅作用于 Chromium Session。
          deps.logger.info(
            "[desktop-network] Chromium network policies refreshed after settings update; extension host and running agents keep startup env until restart",
          );
        } catch (error) {
          deps.logger.warn(
            "[desktop-network] failed to refresh Chromium network policies after settings update:",
            error,
          );
        }
      });

      refreshQueue = task;
      return task.then(() => true);
    },
  };
}
