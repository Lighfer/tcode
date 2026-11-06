import {
  isRemoteWorkspaceIdentity,
  TCODE_APP_VERSION_ENV,
  TCODE_CUA_HUB_PLUGIN_ID,
} from "@tcode/shared";
import {
  ComputerUseRuntimeError,
  isComputerUseRuntimeError,
  resolveInstalledComputerUseRuntime,
  type ComputerUsePluginRuntimeDescriptor,
} from "@tcode/tcode-cua/plugin-runtime";
import type {
  ComputerUseRuntimeStatus,
  ComputerUseRuntimeStatusFailureCode,
} from "../cua-permission-broker/computerUseRuntimeStatus.js";
import type { IPluginManagementService } from "./pluginManagement.js";
import type { TCodeAgentPluginViewParams } from "../tcode-agent/tcodeAgentPluginParams.js";

interface EffectiveComputerUseRuntimeInput {
  pluginService: Pick<IPluginManagementService, "listPlugins">;
  context: TCodeAgentPluginViewParams;
  platform?: NodeJS.Platform;
  arch?: NodeJS.Architecture;
  electronVersion?: string;
  clientVersion?: string;
  /** 默认客户端版本的读取来源；缺省为当前进程环境，测试可注入以避免改写全局环境。 */
  env?: NodeJS.ProcessEnv;
}

type ListedPlugin = Awaited<ReturnType<IPluginManagementService["listPlugins"]>>["plugins"][number];

/** 校验失败的完整记录：说明文本只用于日志，不进入对外投影。 */
export interface ComputerUseRuntimeFailure {
  readonly code: ComputerUseRuntimeStatusFailureCode;
  readonly message: string;
  readonly details?: Readonly<Record<string, string>>;
}

export type ComputerUseRuntimeEvaluation =
  | { readonly state: "inactive" }
  | { readonly state: "ready"; readonly descriptor: ComputerUsePluginRuntimeDescriptor }
  | { readonly state: "unavailable"; readonly failure: ComputerUseRuntimeFailure };

/** 复用现有 CLI 插件事实与作用域优先级，找出需要校验的已启用插件；不另存启用状态。 */
async function findEnabledComputerUsePlugin(
  input: EffectiveComputerUseRuntimeInput,
): Promise<ListedPlugin | undefined> {
  if (
    (input.platform ?? process.platform) !== "win32" ||
    input.context.remoteSessionId ||
    (input.context.workspaceIdentity && isRemoteWorkspaceIdentity(input.context.workspaceIdentity))
  )
    return undefined;
  const outcome = await input.pluginService.listPlugins(input.context);
  const plugin = outcome.plugins.find((item) => item.id === TCODE_CUA_HUB_PLUGIN_ID);
  if (!plugin?.enabled || plugin.packageStatus === "missing") return undefined;
  return plugin;
}

/** 校验已安装的包并派生不可变描述；失败时抛出带原因码的错误。 */
async function validateInstalledComputerUse(
  plugin: ListedPlugin,
  input: EffectiveComputerUseRuntimeInput,
): Promise<ComputerUsePluginRuntimeDescriptor> {
  const descriptor = await resolveInstalledComputerUseRuntime({
    pluginRoot: plugin.rootPath,
    platform: input.platform,
    arch: input.arch,
    electronVersion: input.electronVersion,
    // 原因：调用方（node.ts）从不显式传入客户端版本，运行时校验便回落到 0.0.11 旧常量，
    // 最低客户端为 0.0.18 的 0.6.6 在更新或启用时被拒绝，helper 无法启动。
    // 依据：computer-use.spec.md 要求默认产品解析链读取 Main 注入的 TCODE_APP_VERSION，显式参数优先。
    clientVersion: input.clientVersion ?? (input.env ?? process.env)[TCODE_APP_VERSION_ENV],
  });
  if (descriptor.pluginVersion !== plugin.version)
    throw new ComputerUseRuntimeError(
      "version_mismatch",
      "Computer Use 插件登记版本与安装包不一致",
    );
  return descriptor;
}

function classifyFailure(error: unknown): ComputerUseRuntimeFailure {
  if (isComputerUseRuntimeError(error))
    return {
      code: error.code,
      message: error.message,
      ...(error.details ? { details: error.details } : {}),
    };
  return { code: "unknown", message: error instanceof Error ? error.message : String(error) };
}

/** 复用现有 CLI 插件事实与作用域优先级；只派生不可变描述，不另存启用状态。校验失败时抛出带原因码的错误。 */
export async function resolveEffectiveComputerUseRuntime(
  input: EffectiveComputerUseRuntimeInput,
): Promise<ComputerUsePluginRuntimeDescriptor | undefined> {
  const plugin = await findEnabledComputerUsePlugin(input);
  return plugin ? validateInstalledComputerUse(plugin, input) : undefined;
}

/**
 * 与 resolveEffectiveComputerUseRuntime 共用同一条解析路径，但把校验失败表示为 unavailable，
 * 供 helper 装配与设置页状态查询得出同一结论。
 * 读取插件列表失败不是校验失败，照常抛出，不伪造 unavailable。
 */
export async function evaluateEffectiveComputerUseRuntime(
  input: EffectiveComputerUseRuntimeInput,
): Promise<ComputerUseRuntimeEvaluation> {
  const plugin = await findEnabledComputerUsePlugin(input);
  if (!plugin) return { state: "inactive" };
  try {
    return { state: "ready", descriptor: await validateInstalledComputerUse(plugin, input) };
  } catch (error) {
    return { state: "unavailable", failure: classifyFailure(error) };
  }
}

/** 对外投影：去掉安装路径、运行时描述和说明文本，只留状态、插件版本、原因码与版本事实。 */
export function toComputerUseRuntimeStatus(
  evaluation: ComputerUseRuntimeEvaluation,
): ComputerUseRuntimeStatus {
  switch (evaluation.state) {
    case "inactive":
      return { state: "inactive" };
    case "ready":
      return { state: "ready", pluginVersion: evaluation.descriptor.pluginVersion };
    case "unavailable":
      return {
        state: "unavailable",
        failure: {
          code: evaluation.failure.code,
          ...(evaluation.failure.details ? { details: { ...evaluation.failure.details } } : {}),
        },
      };
  }
}
