import { IProjectService } from "@tcode/services";
import type {
  AppControlDiscoverySource,
  AppControlDiscoverySourceResolverOptions,
} from "#src/app-control-navigation/discovery-contract.js";

export type {
  AppControlDiscoverySource,
  AppControlDiscoveryRegisteredSource,
  AppControlDiscoveryManagedSource,
  AppControlDiscoverySourceResolverOptions,
} from "#src/app-control-navigation/discovery-contract.js";
export { createAppControlNavigationBridge } from "#src/app-control-navigation/hostBridge.js";
export { appNavigationResultMessageSchema } from "#src/app-control-navigation/contract.js";

function assertVirtualProjects(virtualProjects: boolean | undefined): void {
  // 旧 Server 也可能注册兼容项目服务；必须核对握手能力，不能借兼容投影扩大只读发现范围。
  if (virtualProjects !== true) {
    throw Object.assign(new Error("App control discovery requires virtual-project support"), {
      code: "source_unsupported",
    });
  }
}

/** 创建仅读取已有在线来源的发现解析器，不触发连接初始化或身份绑定。 */
export function createAppControlDiscoverySourceResolver(
  options: AppControlDiscoverySourceResolverOptions,
): (hostId: string) => Promise<AppControlDiscoverySource> {
  return async (hostId) => {
    const registered = options.registry.getOnlineSource(hostId);
    if (registered) {
      assertVirtualProjects(registered.capabilities?.virtualProjects);
      const services = registered.services;
      const physicalOwner = registered.capabilities?.physicalOwner?.();
      return {
        // 发现必须保留源身份；绑定身份的项目服务会调用 resolveWorkspace，不能在此复用。
        projects: services.get(IProjectService),
        assertCurrent() {
          // 重连保留 logical handle，但会替换 services 或物理 owner；只比较 handle 会接受旧树。
          if (
            options.registry.getOnlineSource(hostId) !== registered ||
            registered.services !== services ||
            registered.capabilities?.physicalOwner?.() !== physicalOwner
          ) {
            throw new Error("project.host-offline");
          }
          assertVirtualProjects(registered.capabilities?.virtualProjects);
        },
      };
    }
    const manager = options.getSourceServerConnectionManager();
    const source = manager?.listStates().find((state) => state.sourceServerId === hostId);
    const sourceServerId = source?.sourceServerId;
    const connection = sourceServerId ? manager?.getOnlineConnection(sourceServerId) : undefined;
    if (!connection || !sourceServerId || !manager) throw new Error("project.host-offline");
    assertVirtualProjects(connection.serverInfo.capabilities.virtualProjects);
    const projects = connection.services.projectService;
    if (!projects) throw new Error("project.host-offline");
    return {
      projects,
      assertCurrent() {
        if (
          options.getSourceServerConnectionManager() !== manager ||
          manager.getOnlineConnection(sourceServerId) !== connection
        ) {
          throw new Error("project.host-offline");
        }
        assertVirtualProjects(connection.serverInfo.capabilities.virtualProjects);
      },
    };
  };
}
