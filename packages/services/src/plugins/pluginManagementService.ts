// 设置页插件管理薄服务实现——plugins/* 旧协议词的唯一 host 侧消费点。
// 插件安装/市场/启停的事实源在 tcode-cli 进程（读写 ~/.tcode 插件目录并热更新
// 运行态），host 无副本，故实现保持 agent 协议往返；收敛价值在 UI 层不再直触
// ITCodeAgentService，词表消费面从 UI 散点收拢到本文件一处。
import type { ITCodeAgentService } from "../tcode-agent/tcodeAgent.js";
import type { IPluginManagementService } from "./pluginManagement.js";
import type { TCodeAgentPluginViewParams } from "../tcode-agent/tcodeAgentPluginParams.js";

type PluginRuntimeMutationContext = TCodeAgentPluginViewParams & {
  pluginId?: string;
  pluginName?: string;
  marketplace?: string;
};

/** 插件管理变更成功的信号（Window Host 侧）。 */
export interface PluginMutationSucceededEvent {
  /** install、uninstall、update、restore、configure、reset_config、enable、disable 等动作名。 */
  action: string;
  pluginId?: string;
  scope?: "user" | "workspace";
}

interface PluginManagementServiceDependencies {
  beforeRuntimeChanged?: (context: PluginRuntimeMutationContext) => Promise<void>;
  onRuntimeChanged?: (context: PluginRuntimeMutationContext) => Promise<void>;
  /**
   * 插件清单变更成功后的 Window Host 侧回调，供扩展进程重读插件清单或通知插件配置变更。
   * dryRun 不触发。
   */
  onMutationSucceeded?: (event: PluginMutationSucceededEvent) => void;
  tcodeAgentService: Pick<
    ITCodeAgentService,
    | "listPlugins"
    | "getPluginReferenceCatalog"
    | "resolveSuggestedPluginReference"
    | "onDynamicPluginOperationProgress"
    | "getPluginsOverview"
    | "addPluginMarketplace"
    | "removePluginMarketplace"
    | "updatePluginMarketplace"
    | "installPlugin"
    | "cancelPluginOperation"
    | "uninstallPlugin"
    | "updatePlugin"
    | "restoreBuiltinPlugin"
    | "configurePlugin"
    | "resetPluginConfig"
    | "validatePlugin"
    | "describePlugin"
    | "setPluginEnabled"
    | "setWorkspacePluginTrust"
  >;
}

export function createPluginManagementService(
  dependencies: PluginManagementServiceDependencies,
): IPluginManagementService {
  const agent = dependencies.tcodeAgentService;
  let mutationTail: Promise<unknown> = Promise.resolve();
  const mutate = async <T>(
    context: TCodeAgentPluginViewParams,
    operation: () => Promise<T>,
  ): Promise<T> => {
    const flight = mutationTail.then(async () => {
      try {
        await dependencies.beforeRuntimeChanged?.(context);
        return await operation();
      } finally {
        // 包事务失败也要恢复共享宿主 admission，否则后续会话会永久停在维护状态。
        await dependencies.onRuntimeChanged?.(context);
      }
    });
    mutationTail = flight.catch(() => undefined);
    return await flight;
  };
  const emitMutationSucceeded = (
    action: string,
    params: { pluginId?: string; scope?: "user" | "workspace"; dryRun?: boolean },
  ) => {
    if (params.dryRun) {
      return;
    }
    // 通知方故障不能改变已成功的业务返回。
    try {
      dependencies.onMutationSucceeded?.({
        action,
        ...(params.pluginId ? { pluginId: params.pluginId } : {}),
        ...(params.scope ? { scope: params.scope } : {}),
      });
    } catch {
      /* 观察者自行记录错误。 */
    }
  };
  const observe = async <T, P extends object>(
    action: string,
    params: P,
    invoke: (clean: P) => Promise<T>,
  ): Promise<T> => {
    const result = await invoke(params);
    emitMutationSucceeded(
      action,
      params as { pluginId?: string; scope?: "user" | "workspace"; dryRun?: boolean },
    );
    return result;
  };
  return {
    listPlugins: (params) => agent.listPlugins(params),
    getPluginReferenceCatalog: (params) => agent.getPluginReferenceCatalog(params),
    resolveSuggestedPluginReference: (params) => agent.resolveSuggestedPluginReference(params),
    onDynamicPluginOperationProgress: (operationId) =>
      agent.onDynamicPluginOperationProgress(operationId),
    getPluginsOverview: (params) => agent.getPluginsOverview(params),
    addPluginMarketplace: (params) =>
      observe("source_add", params, (clean) => agent.addPluginMarketplace(clean)),
    removePluginMarketplace: (params) =>
      observe("source_remove", params, (clean) => agent.removePluginMarketplace(clean)),
    updatePluginMarketplace: (params) =>
      observe("source_refresh", params, (clean) => agent.updatePluginMarketplace(clean)),
    installPlugin: (params) =>
      observe("install", params, (clean) => mutate(clean, () => agent.installPlugin(clean))),
    cancelPluginOperation: (params) => agent.cancelPluginOperation(params),
    uninstallPlugin: (params) =>
      observe("uninstall", params, (clean) => mutate(clean, () => agent.uninstallPlugin(clean))),
    updatePlugin: (params) =>
      observe("update", params, (clean) => mutate(clean, () => agent.updatePlugin(clean))),
    restoreBuiltinPlugin: (params) =>
      observe("restore", params, (clean) => agent.restoreBuiltinPlugin(clean)),
    configurePlugin: (params) =>
      observe("configure", params, (clean) => agent.configurePlugin(clean)),
    resetPluginConfig: (params) =>
      observe("reset_config", params, (clean) => agent.resetPluginConfig(clean)),
    validatePlugin: (params) => agent.validatePlugin(params),
    describePlugin: (params) => agent.describePlugin(params),
    setPluginEnabled: (params) =>
      observe(params.enabled ? "enable" : "disable", params, (clean) =>
        mutate(clean, () => agent.setPluginEnabled(clean)),
      ),
    setWorkspacePluginTrust: (params) => agent.setWorkspacePluginTrust(params),
  };
}
