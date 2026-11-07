import { readFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { partitionInstalledRecordsAsync } from "@tcode/shared/node";

interface InstalledPluginRoot {
  defaultEnabled: boolean;
  marketplace: string;
  rootPath: string;
}

const INSTALLED_PLUGINS_FILE = "installed_plugins.json";

interface InstalledPluginRecord {
  id: string;
  installPath: string;
  marketplace: string;
  // 完整性校验所需；旧登记可能没有这两项，带封印的登记里缺失会让记录被排除。
  integrity?: string;
  version: string;
}

export async function readInstalledPluginRoots(
  pluginStorageRoot: string,
): Promise<InstalledPluginRoot[]> {
  const records = await readInstalledPluginRecords(pluginStorageRoot);
  return records.map((record) => ({
    defaultEnabled: false,
    marketplace: record.marketplace,
    rootPath: record.installPath,
  }));
}

async function readInstalledPluginRecords(
  pluginStorageRoot: string,
): Promise<InstalledPluginRecord[]> {
  let raw: string;
  try {
    raw = await readFile(join(pluginStorageRoot, INSTALLED_PLUGINS_FILE), "utf-8");
  } catch {
    return [];
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    return [];
  }
  if (!isRecord(parsed) || !Array.isArray(parsed.plugins)) {
    return [];
  }

  const records: InstalledPluginRecord[] = [];
  for (const item of parsed.plugins) {
    if (!isRecord(item)) continue;
    const id = typeof item.id === "string" ? item.id.trim() : "";
    const marketplace = typeof item.marketplace === "string" ? item.marketplace.trim() : "";
    const installPath = typeof item.installPath === "string" ? item.installPath.trim() : "";
    if (!id || !marketplace || !installPath || !isAbsolute(installPath)) {
      continue;
    }
    records.push({
      id,
      installPath,
      marketplace,
      ...(typeof item.integrity === "string" ? { integrity: item.integrity } : {}),
      version: typeof item.version === "string" ? item.version : "",
    });
  }

  // 与适配层同一规则：登记带版本标记时只保留通过封印校验的记录，
  // 避免技能、命令列表里出现运行时不会加载的插件；旧登记整体放行。
  const { trusted } = await partitionInstalledRecordsAsync(
    parsed,
    records,
    (record) => record.installPath,
  );
  return trusted;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
