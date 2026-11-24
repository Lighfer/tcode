import { Emitter, type Event } from "@tcode/rpc";
import type { ExtensionEnv } from "@tcode/shared/extension-host";

export interface EnvState {
  report(next: ExtensionEnv): void;
  current(): ExtensionEnv | null;
  readonly onDidChange: Event<ExtensionEnv>;
  dispose(): void;
}

export function createEnvState(): EnvState {
  let current: ExtensionEnv | null = null;
  const changed = new Emitter<ExtensionEnv>();
  return {
    report(next) {
      if (current && current.locale === next.locale) return;
      current = next;
      changed.fire(next);
    },
    current: () => current,
    onDidChange: changed.event,
    dispose() {
      changed.dispose();
    },
  };
}
