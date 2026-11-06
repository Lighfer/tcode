// Computer Use Helper macOS permission service — services-side descriptor registration.
//
// As part of the single-package merge the type definitions + functional helpers
// (CuaPermissionStatus, CuaPermissionStatusResult, isCuaPermissionStatusAvailable,
// shouldRunCuaScreenCaptureProbe, ICuaPermissionService interface, etc.) moved
// to @tcode/tcode-cua/src/broker/ports.ts. The descriptor registration itself stays in
// services (host control plane — depends on services' createServiceDescriptor
// + @tcode/shared ServiceChannels), so services internal callers (node.ts,
// accessor.ts, services/index.ts) and ui consumers (via @tcode/services root
// export) keep importing `ICuaPermissionService` from this exact path.
//
// producer 只拥有 type contract；VALUE descriptor 继续由 services 的
// createServiceDescriptor 创建，避免 producer 反向依赖 RPC/service registry。

import { ServiceChannels } from "@tcode/shared";

import { createServiceDescriptor } from "../descriptors.js";

// Type layer — type-only imports from the consolidated package (erased by TS
// at compile time; Vite never resolves @tcode/tcode-cua for these).
import type {
  CuaPermissionState,
  CuaPermissionStatus,
  CuaPermissionStatusUnavailable,
  CuaPermissionStatusResult,
  CuaPermissionStatusQueryOptions,
  CuaPermissionRestartResult,
  CuaPermissionRestartOptions,
  ICuaPermissionService as BrokerICuaPermissionService,
} from "@tcode/tcode-cua/broker";
import type { ComputerUseRuntimeStatus } from "./computerUseRuntimeStatus.js";

// Re-export types for consumers.
export type {
  ComputerUseRuntimeFailureView,
  ComputerUseRuntimeStatus,
  ComputerUseRuntimeStatusFailureCode,
} from "./computerUseRuntimeStatus.js";
export type {
  CuaPermissionState,
  CuaPermissionStatus,
  CuaPermissionStatusUnavailable,
  CuaPermissionStatusResult,
  CuaPermissionStatusQueryOptions,
  CuaPermissionRestartResult,
  CuaPermissionRestartOptions,
};

// 只从 producer 的纯 ports subpath 复用值谓词。这里不能从 Node-only broker barrel
// re-export，否则 renderer bundle 会引入 process/node:path/node:crypto；也不能再复制实现，
// 否则“省略 options 是否主动抓屏”这种隐私契约会再次漂移。
export {
  isCuaPermissionStatusAvailable,
  shouldRunCuaScreenCaptureProbe,
} from "@tcode/tcode-cua/broker/ports";

// producer 的 .d.ts 保持上游形状；TCode 自己的只读运行时状态查询在 services 侧补充。
interface CuaPermissionServiceContract extends BrokerICuaPermissionService {
  /**
   * Windows 本机：读取已启用的 Computer Use 插件运行时的当次校验结果。
   * 只读，不启动 helper、不改变插件事实；其余平台与环境返回 inactive。
   */
  getRuntimeStatus(
    workspacePath: string,
    workspaceIdentity?: string,
  ): Promise<ComputerUseRuntimeStatus>;
}

export interface ICuaPermissionService extends CuaPermissionServiceContract {}

export const ICuaPermissionService = createServiceDescriptor<CuaPermissionServiceContract>(
  ServiceChannels.CuaPermission,
);
