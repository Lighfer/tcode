import type { ClientConfigSnapshot } from "@tcode/shared";
import type { IClientConfigService } from "./clientConfig.js";
import {
  createHubPublicConfigReader,
  type HubPublicConfigDependencies,
} from "./hubPublicConfigReader.js";

const FAIL_CLOSED_SNAPSHOT: ClientConfigSnapshot = Object.freeze({
  pluginStoreOrder: null,
});

/**
 * 公开配置由Host只读来源管理，页面不另起下载或接受缓存。
 * 旧装配没有读取端口时继续保持空安全快照。
 */
export function createClientConfigService(
  source?: Pick<IClientConfigService, "getSnapshot"> | HubPublicConfigDependencies,
): IClientConfigService {
  if (source && "apiClient" in source) return createHubPublicConfigReader(source);
  return {
    async getSnapshot(options) {
      // 原实现固定返回空排序，已有插件排序消费者无法看到 Hub 保存的配置。
      // 快照事实和主动刷新仍由原所有者负责，服务只沿同一读取端口投影。
      if (source) return source.getSnapshot(options);
      return { ...FAIL_CLOSED_SNAPSHOT };
    },
  };
}
