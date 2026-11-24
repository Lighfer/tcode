import type { Event, IDisposable } from "@tcode/rpc";
import type { TCodePluginUserConfigOption } from "@tcode/shared";
import {
  ExtensionError,
  type ExtensionSettings,
  type ExtensionSettingsUpdate,
} from "@tcode/shared/extension-host";
import type { ServiceLogger } from "#src/logger/serviceLogger.js";
import type { IPluginManagementService } from "#src/plugins/pluginManagement.js";
import type { PluginUserOptionsReader } from "#src/tcode-agent/pluginHostQueriesClient.js";

export interface SettingsBackendDeps {
  reader: PluginUserOptionsReader | undefined;
  pluginManagement: Pick<IPluginManagementService, "listPlugins" | "configurePlugin">;
  inventoryWorkspacePath: string;
  logger: Pick<ServiceLogger, "info" | "warn">;
}

export interface SettingsBackend {
  get(pluginId: string): Promise<ExtensionSettings>;
  onDidChange(pluginId: string): Event<ExtensionSettings>;
  update(pluginId: string, input: ExtensionSettingsUpdate): Promise<undefined>;
  notifyChanged(pluginId: string): void;
  dispose(): void;
}

function describe(error: unknown): string {
  if (typeof error === "object" && error !== null) {
    const data = (error as { data?: { code?: unknown } }).data;
    if (typeof data?.code === "string") return data.code;
  }
  return error instanceof Error ? error.name : "unknown";
}

function matchesOptionType(
  option: TCodePluginUserConfigOption,
  value: ExtensionSettings["values"][string],
): boolean {
  if (option.type === "number") return typeof value === "number";
  if (option.type === "boolean") return typeof value === "boolean";
  return typeof value === "string";
}

export function createSettingsBackend(deps: SettingsBackendDeps): SettingsBackend {
  const listeners = new Map<string, Set<(settings: ExtensionSettings) => void>>();
  let warnedUnsupported = false;
  let notifyChain: Promise<void> = Promise.resolve();
  let disposed = false;

  const readPlugin = async (pluginId: string) => {
    const result = await deps.pluginManagement.listPlugins({
      workspacePath: deps.inventoryWorkspacePath,
      configScope: "user",
    });
    const plugin = result.plugins.find((candidate) => candidate.id === pluginId);
    if (!plugin) throw new ExtensionError("internal", `plugin is not installed: ${pluginId}`);
    return plugin;
  };

  const readNonSensitive = async (pluginId: string): Promise<ExtensionSettings> => {
    const plugin = await readPlugin(pluginId);
    const values: ExtensionSettings["values"] = {};
    for (const [key, option] of Object.entries(plugin.userConfig ?? {})) {
      if (option.sensitive !== true && option.default !== undefined) values[key] = option.default;
    }
    return { values: { ...values, ...plugin.configuredOptions } };
  };

  const get = async (pluginId: string): Promise<ExtensionSettings> => {
    let result: Awaited<ReturnType<PluginUserOptionsReader["readPluginUserOptions"]>>;
    try {
      result = deps.reader
        ? await deps.reader.readPluginUserOptions({ pluginId })
        : { supported: false };
    } catch (error) {
      deps.logger.warn(undefined, `settings read failed plugin=${pluginId} (${describe(error)})`);
      throw new ExtensionError("internal", `settings are not available: ${pluginId}`);
    }
    if (result.supported) return { values: result.values };
    if (!warnedUnsupported) {
      warnedUnsupported = true;
      deps.logger.warn(
        undefined,
        "plugins/readUserOptions is not supported by this CLI; settings.get returns non-sensitive values only",
      );
    }
    return readNonSensitive(pluginId);
  };

  const update = async (pluginId: string, input: ExtensionSettingsUpdate): Promise<undefined> => {
    const userConfig = (await readPlugin(pluginId)).userConfig ?? {};
    const values = input.values ?? {};
    const clear = input.clear ?? [];
    const unknown = [...new Set([...Object.keys(values), ...clear])].filter(
      (key) => !Object.hasOwn(userConfig, key),
    );
    if (unknown.length > 0) {
      throw new ExtensionError(
        "invalid-input",
        `settings.update: not in this plugin's userConfig: ${unknown.join(", ")}`,
      );
    }
    const mismatched = Object.entries(values)
      .filter(([key, value]) => !matchesOptionType(userConfig[key]!, value))
      .map(([key]) => key);
    if (mismatched.length > 0) {
      throw new ExtensionError(
        "invalid-input",
        `settings.update: value type does not match userConfig: ${mismatched.join(", ")}`,
      );
    }
    try {
      await deps.pluginManagement.configurePlugin({
        workspacePath: deps.inventoryWorkspacePath,
        pluginId,
        options: values,
        ...(clear.length > 0 ? { clearOptionKeys: clear } : {}),
        scope: "user",
      });
    } catch (error) {
      deps.logger.warn(undefined, `settings update failed plugin=${pluginId} (${describe(error)})`);
      throw new ExtensionError("internal", `settings could not be saved: ${pluginId}`);
    }
    deps.logger.info(
      undefined,
      `settings update plugin=${pluginId} keys=${Object.keys(values).length} cleared=${clear.length}`,
    );
    return undefined;
  };

  return {
    get,
    update,
    onDidChange: (pluginId) =>
      ((listener: (settings: ExtensionSettings) => void): IDisposable => {
        let set = listeners.get(pluginId);
        if (!set) {
          set = new Set();
          listeners.set(pluginId, set);
        }
        set.add(listener);
        return {
          dispose() {
            const current = listeners.get(pluginId);
            current?.delete(listener);
            if (current?.size === 0) listeners.delete(pluginId);
          },
        };
      }) satisfies Event<ExtensionSettings>,
    notifyChanged(pluginId) {
      if (disposed) return;
      notifyChain = notifyChain.then(async () => {
        const subscribers = listeners.get(pluginId);
        if (disposed || !subscribers?.size) {
          deps.logger.info(undefined, `settings changed plugin=${pluginId} subscribers=0`);
          return;
        }
        const settings = await get(pluginId).catch(() => null);
        if (!settings || disposed) return;
        const current = [...(listeners.get(pluginId) ?? [])];
        deps.logger.info(
          undefined,
          `settings changed plugin=${pluginId} keys=${Object.keys(settings.values).length} subscribers=${current.length}`,
        );
        for (const listener of current) listener(settings);
      });
    },
    dispose() {
      disposed = true;
      listeners.clear();
    },
  };
}
