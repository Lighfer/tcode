import { accessSync, cpSync, mkdirSync, readFileSync } from "node:fs";
import { access, cp, mkdir, readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, resolve, sep } from "node:path";

export function keyringPlatformPackage(platformKey) {
  const match = /^(darwin|linux|win32)-(x64|arm64)$/.exec(platformKey);
  if (!match) throw new Error(`Unsupported keyring platform: ${platformKey}`);
  return `@napi-rs/keyring-${platformKey}${match[1] === "linux" ? "-gnu" : match[1] === "win32" ? "-msvc" : ""}`;
}

function resolveKeyringCopyEntries({ sourceRoot, targetRoot, platformKey }) {
  const require = createRequire(resolve(sourceRoot, "package.json"));
  const nativeName = keyringPlatformPackage(platformKey);
  return ["@napi-rs/keyring", nativeName].map((name) => {
    const source = dirname(require.resolve(`${name}/package.json`));
    return {
      name,
      isNative: name === nativeName,
      source,
      target: resolve(targetRoot, "node_modules", name),
    };
  });
}

/** dev 与打包使用同一依赖布局；原生包不能内联进 JS，也不能混入其他目标平台。 */
export async function stageCredentialKeyring({ sourceRoot, targetRoot, platformKey }) {
  for (const entry of resolveKeyringCopyEntries({ sourceRoot, targetRoot, platformKey })) {
    if (entry.isNative) {
      const manifest = JSON.parse(await readFile(resolve(entry.source, "package.json"), "utf8"));
      await access(resolve(entry.source, manifest.main));
    }
    await mkdir(dirname(entry.target), { recursive: true });
    await cp(entry.source, entry.target, {
      recursive: true,
      dereference: true,
      filter: (file) => !file.slice(entry.source.length).split(sep).includes("node_modules"),
    });
  }
}

/** 同步版本供 stageAgentBundle 等同步打包入口调用，与 stageCredentialKeyring 保持完全一致的布局。 */
export function stageCredentialKeyringSync({ sourceRoot, targetRoot, platformKey }) {
  for (const entry of resolveKeyringCopyEntries({ sourceRoot, targetRoot, platformKey })) {
    if (entry.isNative) {
      const manifest = JSON.parse(readFileSync(resolve(entry.source, "package.json"), "utf8"));
      accessSync(resolve(entry.source, manifest.main));
    }
    mkdirSync(dirname(entry.target), { recursive: true });
    cpSync(entry.source, entry.target, {
      recursive: true,
      dereference: true,
      filter: (file) => !file.slice(entry.source.length).split(sep).includes("node_modules"),
    });
  }
}
