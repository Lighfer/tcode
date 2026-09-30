import { existsSync } from "node:fs";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { describePublishedRelease, type PublishedState } from "./catalog/builtinRelease.js";
import type { HubContext } from "./context.js";
import { isUpdateMetadataName } from "./updates/updateMetadata.js";

interface HubOverview {
  dataDir: string;
  staticDir: string;
  database: { path: string; schemaVersion: number };
  runtime: { nodeVersion: string; uptimeSeconds: number };
  counts: {
    scenes: number;
    providerPresets: number;
    plugins: number;
    shares: number;
    configOverrides: number;
  };
  catalog: PublishedState;
  /** 更新源根目录下的更新元数据文件名（latest.yml 等）。 */
  updateMetadataFiles: string[];
  landingPageDeployed: boolean;
  adminEnabled: boolean;
  adminPageDeployed: boolean;
  /** 管理台单次上传的字节上限，管理页据此在上传前预检。 */
  maxUploadBytes: number;
  publicUrl: string | null;
}

async function listUpdateMetadataFiles(staticDir: string): Promise<string[]> {
  const entries = await readdir(staticDir, { withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile() && isUpdateMetadataName(entry.name))
    .map((entry) => entry.name)
    .sort();
}

/** 命令行 doctor 与管理界面概览共用的运行状况快照，避免两处各自统计。 */
export async function collectHubOverview(hub: HubContext): Promise<HubOverview> {
  const version = hub.db.prepare("PRAGMA user_version").get() as { user_version: number };
  return {
    dataDir: hub.config.dataDir,
    staticDir: hub.paths.staticDir,
    database: { path: hub.paths.database, schemaVersion: version.user_version },
    runtime: { nodeVersion: process.version, uptimeSeconds: Math.floor(process.uptime()) },
    counts: {
      scenes: hub.scenes.list().length,
      providerPresets: hub.providerPresets.count(),
      plugins: hub.plugins.list().length,
      shares: hub.shares.listConfirmed().length,
      configOverrides: Object.keys(hub.clientConfigs.overrides()).length,
    },
    catalog: await describePublishedRelease(hub.paths),
    updateMetadataFiles: await listUpdateMetadataFiles(hub.paths.staticDir),
    landingPageDeployed: existsSync(join(hub.config.webDir, "index.html")),
    adminEnabled: hub.config.admin.token !== null,
    adminPageDeployed: existsSync(join(hub.config.admin.webDir, "index.html")),
    maxUploadBytes: hub.config.admin.maxUploadBytes,
    publicUrl: hub.config.publicUrl,
  };
}
