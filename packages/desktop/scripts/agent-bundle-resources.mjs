// 随包 Agent 目录（resources/glm）的 electron-builder extraResources 条目。
import { existsSync, readFileSync } from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";
import { keyringPlatformPackage } from "../../../scripts/stage-credential-keyring.mjs";

const AGENT_RESOURCE_FILTER = ["**/*", "!**/*.map"];
const defaultDesktopRoot = resolve(import.meta.dirname, "..");

/**
 * 返回指定平台键（如 win32-x64、darwin-arm64、linux-x64）需要复制的 Agent 目录条目。
 *
 * electron-builder 复制 extraResources 目录时无条件丢弃“来源目录根下的 node_modules”
 * （app-builder-lib 的 createFilter，filter 无法放行），复制整个 glm 的条目因此带不上
 * glm/node_modules。全平台均暂存了 @napi-rs/keyring（Windows 额外暂存了 koffi），
 * 当构建物存在 glm/node_modules 时必须再用一条以 node_modules 自身为来源的条目复制。
 *
 * @param {string} platformKey bundled-agents 的平台键，形如 `win32-x64`。
 * @param {{ desktopRoot?: string }} [options] 可选配置，默认使用当前桌面包根目录。
 * @returns {{ from: string, to: string, filter: string[] }[]} 相对桌面包根目录的条目。
 */
export function agentBundleExtraResources(platformKey, options = {}) {
  const desktopRoot = options.desktopRoot ?? defaultDesktopRoot;
  const stagedGlmDir = `bundled-agents/${platformKey}/glm`;
  const entries = [{ from: stagedGlmDir, to: "glm", filter: AGENT_RESOURCE_FILTER }];

  if (existsSync(resolve(desktopRoot, stagedGlmDir, "node_modules"))) {
    entries.push({
      from: `${stagedGlmDir}/node_modules`,
      to: "glm/node_modules",
      filter: AGENT_RESOURCE_FILTER,
    });
  }

  return entries;
}

function isRelativeWithin(baseDir, targetPath) {
  const rel = relative(baseDir, targetPath);
  return rel !== "" && !rel.startsWith("..") && !isAbsolute(rel);
}

/**
 * 检查安装包 resources/glm/node_modules/@napi-rs/keyring 与目标平台原生二进制是否存在，
 * 返回问题描述列表（空数组表示通过）。
 */
export function verifyStagedCredentialKeyring({ resourcesDir, platformKey }) {
  const problems = [];
  const nodeModulesDir = resolve(resourcesDir, "glm", "node_modules");
  const wrapperRoot = resolve(nodeModulesDir, "@napi-rs", "keyring");
  const wrapperManifestPath = resolve(wrapperRoot, "package.json");
  if (!existsSync(wrapperManifestPath)) {
    problems.push(`missing @napi-rs/keyring manifest: ${wrapperManifestPath}`);
  } else {
    try {
      const wrapperManifest = JSON.parse(readFileSync(wrapperManifestPath, "utf8"));
      const entryRelative =
        typeof wrapperManifest?.main === "string" && wrapperManifest.main.trim()
          ? wrapperManifest.main.trim()
          : "index.js";
      const entryPath = resolve(wrapperRoot, entryRelative);
      if (!isRelativeWithin(wrapperRoot, entryPath) || !existsSync(entryPath)) {
        problems.push(`missing @napi-rs/keyring entry: ${entryPath}`);
      }
    } catch (error) {
      problems.push(
        `invalid @napi-rs/keyring manifest (${wrapperManifestPath}): ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  let nativePackageName;
  try {
    nativePackageName = keyringPlatformPackage(platformKey);
  } catch (error) {
    problems.push(error instanceof Error ? error.message : String(error));
    return problems;
  }

  const nativeRoot = resolve(nodeModulesDir, nativePackageName);
  const nativeManifestPath = resolve(nativeRoot, "package.json");
  if (!existsSync(nativeManifestPath)) {
    problems.push(`missing ${nativePackageName} manifest: ${nativeManifestPath}`);
    return problems;
  }

  try {
    const nativeManifest = JSON.parse(readFileSync(nativeManifestPath, "utf8"));
    const mainRelative = typeof nativeManifest?.main === "string" ? nativeManifest.main.trim() : "";
    if (!mainRelative) {
      problems.push(`missing main entry in ${nativeManifestPath}`);
      return problems;
    }
    const nativeBinaryPath = resolve(nativeRoot, mainRelative);
    if (!isRelativeWithin(nativeRoot, nativeBinaryPath) || !existsSync(nativeBinaryPath)) {
      problems.push(`missing ${nativePackageName} native binary: ${nativeBinaryPath}`);
    }
  } catch (error) {
    problems.push(
      `invalid ${nativePackageName} manifest (${nativeManifestPath}): ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }

  return problems;
}
