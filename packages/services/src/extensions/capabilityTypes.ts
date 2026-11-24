import type { IDisposable } from "@tcode/rpc";
import type { ExtensionError } from "@tcode/shared/extension-host";

export interface CapabilityCallContext {
  pluginId: string;
  gen: number;
}

export type CapabilitySubscription<T> = (
  listener: (event: T) => void,
  fail: (error: ExtensionError) => void,
) => IDisposable;
