#!/usr/bin/env node
import { withMarketplaceLock } from "./marketplace-files.mjs";
import { preflightPlugin } from "./validate-plugin.mjs";
import { dirname, resolve } from "node:path";
import {
  assertPluginName,
  fail,
  parseArgs,
  requiredFlag,
  readDirectoryPluginVersion,
  writeJsonAtomic,
} from "./lib.mjs";

function usage() {
  return [
    "用法：",
    "  node marketplace-files.mjs --name <marketplace-id> --plugin-name <name> --plugin-path <path> --out <marketplace.json>",
    "",
    "从插件清单读取版本，生成包含一个目录插件的本地市场文件。",
  ].join("\n");
}

try {
  const flags = parseArgs(process.argv.slice(2));
  if (flags.help) {
    console.log(usage());
    process.exit(0);
  }
  const name = requiredFlag(flags, "name");
  const pluginName = requiredFlag(flags, "plugin-name");
  const pluginPath = requiredFlag(flags, "plugin-path");
  const out = resolve(requiredFlag(flags, "out"));
  assertPluginName(name);
  assertPluginName(pluginName);
  const version = await readDirectoryPluginVersion(pluginPath, pluginName, dirname(out));

  const manifest = {
    name,
    description: `本地 TCode 插件市场 ${name}`,
    plugins: [
      {
        name: pluginName,
        version,
        source: { source: "directory", path: pluginPath },
      },
    ],
  };
  const errors = await preflightPlugin(resolve(dirname(out),pluginPath));
  if (errors.length) throw new Error(errors.join("\n"));
  await withMarketplaceLock(out, () => writeJsonAtomic(out, manifest));
  console.log(JSON.stringify({ marketplace: out, name, pluginName, version }, null, 2));
} catch (error) {
  fail(error);
}
