#!/usr/bin/env node
import { resolve } from "node:path";
import {
  assertPluginName,
  fail,
  parseArgs,
  readDirectoryPluginVersion,
  readJsonAsync,
  requiredFlag,
  writeJsonAtomic,
} from "./lib.mjs";

function usage() {
  return [
    "用法：",
    "  node upsert-dev-marketplace.mjs --marketplace-dir <dir> --plugin-name <name> --plugin-path <path> [--marketplace-name <id>]",
    "",
    "读取插件清单版本并登记个人市场；修改插件版本后重新运行本命令，再刷新市场并更新安装。",
  ].join("\n");
}

try {
  const flags = parseArgs(process.argv.slice(2));
  if (flags.help) {
    console.log(usage());
    process.exit(0);
  }
  const marketplaceDir = resolve(requiredFlag(flags, "marketplace-dir"));
  const pluginName = requiredFlag(flags, "plugin-name");
  const pluginPath = requiredFlag(flags, "plugin-path");
  const marketplaceName =
    typeof flags["marketplace-name"] === "string" && flags["marketplace-name"].trim()
      ? flags["marketplace-name"].trim()
      : "tcode-dev-plugins";
  assertPluginName(pluginName);
  assertPluginName(marketplaceName);

  const manifestPath = resolve(marketplaceDir, "marketplace.json");
  // 客户端只比较市场发布的版本；旧脚本未写入版本，修改插件清单后也无法发现更新。
  const version = await readDirectoryPluginVersion(pluginPath, pluginName, marketplaceDir);
  const existing = await readJsonAsync(manifestPath, { allowMissing: true });
  const plugins = Array.isArray(existing?.plugins) ? [...existing.plugins] : [];
  const index = plugins.findIndex((entry) => entry && entry.name === pluginName);
  const nextEntry = {
    ...(index >= 0 ? plugins[index] : {}),
    name: pluginName,
    version,
    source: { source: "directory", path: pluginPath },
  };
  if (index >= 0) plugins[index] = nextEntry;
  else plugins.push(nextEntry);

  await writeJsonAtomic(manifestPath, {
    ...existing,
    name: typeof existing?.name === "string" ? existing.name : marketplaceName,
    description:
      typeof existing?.description === "string"
        ? existing.description
        : `本地 TCode 插件市场 ${marketplaceName}`,
    plugins,
  });

  console.log(
    JSON.stringify(
      {
        marketplace: manifestPath,
        pluginName,
        version,
        addAsPersonalSource: manifestPath,
      },
      null,
      2,
    ),
  );
} catch (error) {
  fail(error);
}
