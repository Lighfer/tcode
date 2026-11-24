import type { ISettingService } from "@tcode/services";
import type { AppSettings, IPlatformService } from "@tcode/shared";

const NETWORK_SYNC_KEYS = [
  "httpProxy",
  "httpProxyNoProxy",
  "httpProxyCaCertPath",
  "embeddedBrowserAllowInsecureCertificates",
] as const;

function pickImmediateNetworkPatch(patch: Partial<AppSettings>): Partial<AppSettings> | null {
  const picked: Partial<AppSettings> = {};
  let hasNetworkField = false;

  for (const key of NETWORK_SYNC_KEYS) {
    if (!Object.hasOwn(patch, key)) {
      continue;
    }
    hasNetworkField = true;
    const value = patch[key];
    if (key === "embeddedBrowserAllowInsecureCertificates") {
      picked[key] = value as boolean | undefined;
    } else {
      picked[key] = typeof value === "string" ? value : "";
    }
  }

  return hasNetworkField ? picked : null;
}

/**
 * 包装本地 Host 的 settingService.update：当设置页直接保存网络或证书项并落盘成功后，
 * 立即通过平台同步通道通知主进程刷新 Chromium Session 代理与证书校验策略。
 */
export function wrapSettingServiceWithNetworkPolicySync(
  settingService: ISettingService,
  platform: Pick<IPlatformService, "syncAppSettings">,
): ISettingService {
  const wrappedUpdate: ISettingService["update"] = async (patch, expectedAccountSettings) => {
    if (expectedAccountSettings) {
      await settingService.update(patch, expectedAccountSettings);
    } else {
      await settingService.update(patch);
    }
    const networkPatch = pickImmediateNetworkPatch(patch);
    if (networkPatch) {
      platform.syncAppSettings?.(networkPatch);
    }
  };

  // rawServices.settingService 来自 ProxyChannel.toService，底层 Proxy 未实现 ownKeys；
  // 必须用 Proxy 转发成员访问，避免对象展开丢失 get 等其余方法。
  return new Proxy(settingService, {
    get(target, prop, receiver) {
      if (prop === "update") {
        return wrappedUpdate;
      }
      const value = Reflect.get(target, prop, receiver);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}
