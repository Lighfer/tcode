export declare const COMPUTER_USE_HUB_PLUGIN_ID: "computer-use@tcode-hub";
export interface ComputerUsePluginRuntimeDescriptor {
  readonly pluginId: "computer-use@tcode-hub";
  readonly pluginVersion: string;
  readonly minimumClientVersion: string;
  readonly pluginRoot: string;
  readonly platform: "win32";
  readonly arch: "x64";
  readonly electronVersion: string;
  readonly runtimeEntry: string;
  readonly sdkEntry: string;
  readonly helperEntry: string;
  readonly nativeAddon: string;
  readonly fingerprint: string;
}
/** 已安装运行时校验失败的稳定原因码；触发条件见 computer-use-plugin.spec.md。 */
export type ComputerUseRuntimeFailureCode =
  | "platform_unsupported"
  | "package_unavailable"
  | "package_invalid"
  | "manifest_incompatible"
  | "client_version_unsupported"
  | "electron_incompatible"
  | "integrity_failed"
  | "version_mismatch";
/** 版本事实：只含版本号，不含本机路径。 */
export type ComputerUseRuntimeFailureDetails = Readonly<Record<string, string>>;
export declare class ComputerUseRuntimeError extends Error {
  readonly code: ComputerUseRuntimeFailureCode;
  readonly details?: ComputerUseRuntimeFailureDetails;
  constructor(
    code: ComputerUseRuntimeFailureCode,
    message: string,
    options?: { readonly details?: ComputerUseRuntimeFailureDetails; readonly cause?: unknown },
  );
}
/** 只按名称与原因码识别，容忍打包后存在多份模块副本。 */
export declare function isComputerUseRuntimeError(value: unknown): value is ComputerUseRuntimeError;
export declare function resolveInstalledComputerUseRuntime(options: {
  pluginRoot: string;
  clientVersion?: string;
  platform?: NodeJS.Platform;
  arch?: NodeJS.Architecture;
  electronVersion?: string;
}): Promise<ComputerUsePluginRuntimeDescriptor>;
