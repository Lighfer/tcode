import {
  ensureHubDirectories,
  loadHubConfig,
  resolveHubPaths,
  type HubConfig,
  type HubPaths,
} from "./config.js";
import { SkillMarket } from "./skills/skillMarket.js";
import { HubControlService } from "./control/hubControl.js";
import { join } from "node:path";
import { OfficialPluginMirror } from "./marketplace/officialPluginMirror.js";
import { ShareFiles } from "./share/shareFiles.js";
import { ClientConfigStore } from "./store/clientConfigs.js";
import { openDatabase, type HubDatabase } from "./store/database.js";
import { HubMessageStore } from "./store/hubMessages.js";
import { PluginStore } from "./store/plugins.js";
import { ProviderPresetStore } from "./store/providerPresets.js";
import { ScenesStore } from "./store/scenes.js";
import { SettingsStore } from "./store/settings.js";
import { ShareStore } from "./store/shares.js";
import { TerminalStore } from "./store/terminals.js";
import { ClientUsageStore } from "./usage/clientUsage.js";
import { readCurrentIpUsers, type IpUsersView } from "./usage/ipUsers.js";

/** HTTP 路由与 CLI 共用的运行时依赖集合，进程内单例。 */
export interface HubContext {
  config: HubConfig;
  paths: HubPaths;
  db: HubDatabase;
  settings: SettingsStore;
  clientConfigs: ClientConfigStore;
  scenes: ScenesStore;
  providerPresets: ProviderPresetStore;
  terminals: TerminalStore;
  usage: ClientUsageStore;
  ipUsers: () => Promise<IpUsersView>;
  messages: HubMessageStore;
  control: HubControlService;
  skills: SkillMarket;
  plugins: PluginStore;
  mirror: OfficialPluginMirror;
  shares: ShareStore;
  shareFiles: ShareFiles;
}

export function createHubContext(config: HubConfig = loadHubConfig()): HubContext {
  const paths = resolveHubPaths(config);
  ensureHubDirectories(paths);
  const db = openDatabase(paths.database);
  const settings = new SettingsStore(db);
  const providerPresets = new ProviderPresetStore(db);
  const clientConfigs = new ClientConfigStore(settings);
  const terminals = new TerminalStore(db, { maxTerminals: config.clients.maxTerminals });
  const messages = new HubMessageStore(db, terminals);
  return {
    config,
    paths,
    db,
    settings,
    clientConfigs,
    scenes: new ScenesStore(db),
    providerPresets,
    terminals,
    usage: new ClientUsageStore(db, terminals, { retentionDays: config.usage.retentionDays }),
    ipUsers: readCurrentIpUsers,
    messages,
    control: new HubControlService(terminals, providerPresets, messages),
    skills: new SkillMarket(settings, join(config.dataDir, "skills")),
    plugins: new PluginStore(db),
    mirror: new OfficialPluginMirror({ settings, root: join(config.dataDir, "official-plugins") }),
    shares: new ShareStore(db),
    shareFiles: new ShareFiles(paths.sharesDir),
  };
}
