import type { SqliteSessionStore } from "@tcode/adapters/storage";
import {
  HubUsageReporter,
  resolveNodeProviderRuntimePaths,
  HUB_MANAGED_PROVIDER_CONFIG_FILE_NAME,
} from "@tcode/provider-node";
import { resolveRuntimeTCodeEndpointOrigin, TCODE_VERSION } from "@tcode/shared";
import { dirname, join } from "node:path";
import { release } from "node:os";

const active = new WeakSet<SqliteSessionStore>();
/** bootstrap 装配网络与存储端口；不进入 runtime admission，不恢复外部遥测。 */
export function startHubUsageReporting(
  store: SqliteSessionStore,
  env: Readonly<Record<string, string | undefined>>,
): void {
  if (active.has(store)) return;
  const paths = resolveNodeProviderRuntimePaths(env);
  if (!paths) return;
  active.add(store);
  const configRoot = dirname(paths.personalFilePath);
  const reporter = new HubUsageReporter({
    configRoot,
    managedFilePath:
      paths.hubManagedFilePath ?? join(configRoot, HUB_MANAGED_PROVIDER_CONFIG_FILE_NAME),
    resolveEndpointOrigin: () => resolveRuntimeTCodeEndpointOrigin(env),
    request: globalThis.fetch,
    source: store,
    metadata: {
      platform:
        process.platform === "win32" || process.platform === "darwin" ? process.platform : "linux",
      osVersion: release().slice(0, 64),
      architecture: process.arch,
      appVersion: (env.TCODE_APP_VERSION ?? TCODE_VERSION).slice(0, 64),
    },
  });
  const stopUsageListener = store.onDidRecordModelUsage(() => {
    void reporter.flush();
  });
  store.onDidClose(() => {
    stopUsageListener();
    reporter.dispose();
    active.delete(store);
  });
  reporter.start();
}
