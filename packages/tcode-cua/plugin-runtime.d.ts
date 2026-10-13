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
export declare function resolveInstalledComputerUseRuntime(options: {
  pluginRoot: string;
  clientVersion?: string;
  platform?: NodeJS.Platform;
  arch?: NodeJS.Architecture;
  electronVersion?: string;
}): Promise<ComputerUsePluginRuntimeDescriptor>;
