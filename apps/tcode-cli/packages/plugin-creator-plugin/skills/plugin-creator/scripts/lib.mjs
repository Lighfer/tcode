import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { basename, dirname, resolve } from "node:path";

export const PLUGIN_NAME_PATTERN = /^[a-z0-9][a-z0-9._-]{0,127}$/;

export function parseArgs(argv) {
  const flags = {};
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token.startsWith("--")) continue;
    const key = token.slice(2);
    const next = argv[index + 1];
    if (!next || next.startsWith("--")) {
      flags[key] = true;
      continue;
    }
    flags[key] = next;
    index += 1;
  }
  return flags;
}

export function requiredFlag(flags, name) {
  const value = typeof flags[name] === "string" ? flags[name].trim() : "";
  if (!value) throw new Error(`Missing required --${name}`);
  return value;
}

export function assertPluginName(name) {
  if (!PLUGIN_NAME_PATTERN.test(name)) {
    throw new Error(
      `Invalid plugin or marketplace name "${name}". Use lowercase kebab-case, starting with a letter or digit.`,
    );
  }
}

export function writeTextFile(path, contents) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, contents, "utf8");
}

export function readJson(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}

export function writeJson(path, value) {
  writeTextFile(path, `${JSON.stringify(value, null, 2)}\n`);
}

export function pluginManifestPath(pluginRoot) {
  return resolve(pluginRoot, ".tcode-plugin", "plugin.json");
}

export function fail(error) {
  const message = error instanceof Error ? error.message : String(error);
  console.error(message);
  process.exitCode = 1;
}

export async function readJsonAsync(path, { allowMissing = false } = {}) {
  let text;
  try {
    text = await readFile(path, "utf8");
  } catch (error) {
    if (allowMissing && error.code === "ENOENT") return null;
    throw new Error(`无法读取配置文件：${path}`, { cause: error });
  }
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`配置文件不是有效的 JSON：${path}`, { cause: error });
  }
}

export async function readDirectoryPluginVersion(pluginPath, pluginName, marketplaceDirectory) {
  const manifest = await readJsonAsync(
    pluginManifestPath(resolve(marketplaceDirectory, pluginPath)),
  );
  if (manifest?.name !== pluginName) throw new Error("插件清单名称与登记名称不一致");
  const version = typeof manifest.version === "string" ? manifest.version.trim() : "";
  if (!version) throw new Error("插件清单必须提供非空版本");
  return version;
}

export async function writeJsonAtomic(path, value) {
  await mkdir(dirname(path), { recursive: true });
  const temporary = resolve(dirname(path), `${basename(path)}.tmp-${randomUUID()}`);
  let created = false;
  try {
    await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, { flag: "wx", mode: 0o600 });
    created = true;
    await rename(temporary, path);
  } finally {
    if (created)
      await unlink(temporary).catch((error) => {
        if (error.code !== "ENOENT") throw error;
      });
  }
}
