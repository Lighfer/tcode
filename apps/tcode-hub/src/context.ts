import {
  ensureHubDirectories,
  loadHubConfig,
  resolveHubPaths,
  type HubConfig,
  type HubPaths,
} from "./config.js";
import { ShareFiles } from "./share/shareFiles.js";
import { ClientConfigStore } from "./store/clientConfigs.js";
import { openDatabase, type HubDatabase } from "./store/database.js";
import { PluginStore } from "./store/plugins.js";
import { ProviderPresetStore } from "./store/providerPresets.js";
import { ScenesStore } from "./store/scenes.js";
import { SettingsStore } from "./store/settings.js";
import { ShareStore } from "./store/shares.js";

/** HTTP 路由与 CLI 共用的运行时依赖集合，进程内单例。 */
export interface HubContext {
  config: HubConfig;
  paths: HubPaths;
  db: HubDatabase;
  settings: SettingsStore;
  clientConfigs: ClientConfigStore;
  scenes: ScenesStore;
  providerPresets: ProviderPresetStore;
  plugins: PluginStore;
  shares: ShareStore;
  shareFiles: ShareFiles;
}

export function createHubContext(config: HubConfig = loadHubConfig()): HubContext {
  const paths = resolveHubPaths(config);
  ensureHubDirectories(paths);
  const db = openDatabase(paths.database);
  const settings = new SettingsStore(db);
  return {
    config,
    paths,
    db,
    settings,
    clientConfigs: new ClientConfigStore(settings),
    scenes: new ScenesStore(db),
    providerPresets: new ProviderPresetStore(db),
    plugins: new PluginStore(db),
    shares: new ShareStore(db),
    shareFiles: new ShareFiles(paths.sharesDir),
  };
}
