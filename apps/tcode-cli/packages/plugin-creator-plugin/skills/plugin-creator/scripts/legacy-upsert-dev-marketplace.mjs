#!/usr/bin/env node
import { realpath } from "node:fs/promises";
import { withMarketplaceLock } from "./marketplace-files.mjs";
import { preflightPlugin } from "./validate-plugin.mjs";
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
  const sourceRoot = await realpath(resolve(marketplaceDir, pluginPath));
  const errors = await preflightPlugin(sourceRoot);
  if (errors.length) throw new Error(errors.join("\n"));
  await withMarketplaceLock(manifestPath, async () => {
  const existing = await readJsonAsync(manifestPath, { allowMissing: true });
  if (existing && (!Array.isArray(existing.plugins) || typeof existing.name !== "string")) throw new Error("已有市场结构不正确，原文件已保留");
  const plugins = Array.isArray(existing?.plugins) ? [...existing.plugins] : [];
  const index = plugins.findIndex((entry) => entry && entry.name === pluginName);
  if (index >= 0) {
    const source = plugins[index].source;
    if (!source || source.source !== "directory" || typeof source.path !== "string" || await realpath(resolve(marketplaceDir,source.path)) !== sourceRoot) throw new Error("已有插件来源冲突，原市场已保留");
  }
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
