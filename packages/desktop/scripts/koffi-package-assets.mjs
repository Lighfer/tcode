// 随包 Agent 的 koffi 原生运行时暂存。
//
// tcode.cjs 把 koffi 作为 external（esbuild 无法内联按平台分发的 `.node` 文件），
// 安装后的 Agent 目录没有 hoisted node_modules，必须在 glm/node_modules/koffi
// 放入入口文件和目标平台的原生文件。Windows 的 MCP stdio 与 Bash 进程树托管
// （Job Object）依赖它；缺失时会退回逐条 taskkill，多插件并发关闭时超时失败。
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { resolve } from "node:path";

function resolveKoffiRoot(koffiPackageRoot) {
  const candidates = [
    resolve(koffiPackageRoot),
    resolve(koffiPackageRoot, "node_modules", "koffi"),
  ];
  const virtualStore = resolve(koffiPackageRoot, "..", "..", "..", "..", "node_modules", ".pnpm");
  candidates.push(resolve(virtualStore, "..", "koffi"));
  if (existsSync(virtualStore)) {
    for (const entry of readdirSync(virtualStore)) {
      if (entry.startsWith("koffi@"))
        candidates.push(resolve(virtualStore, entry, "node_modules", "koffi"));
    }
  }
  for (const candidate of candidates) {
    const packageJson = resolve(candidate, "package.json");
    if (!existsSync(packageJson)) continue;
    try {
      if (JSON.parse(readFileSync(packageJson, "utf8")).name === "koffi") return candidate;
    } catch {
      // Continue searching other installation locations.
    }
  }
  throw new Error(
    `[koffi-package-assets] cannot resolve installed koffi package from ${koffiPackageRoot}`,
  );
}

function koffiPlatformKey(targetPlatform) {
  return `${targetPlatform.os}_${targetPlatform.arch}`;
}

/**
 * 把 bundled-agents 的平台键（如 win32-x64）转成 koffi 暂存目标。
 * 只有 Windows 需要 koffi（Job Object 进程树托管），其他平台返回 undefined，不带原生文件。
 */
export function resolveKoffiTargetPlatform(platformKey) {
  const [os, arch] = String(platformKey).split("-");
  return os === "win32" && arch ? { os, arch } : undefined;
}

export function stageKoffiIntoBundledAgents({ koffiPackageRoot, glmDir, targetPlatform }) {
  if (!koffiPackageRoot || !glmDir || !targetPlatform?.os || !targetPlatform?.arch) {
    throw new Error(
      "[koffi-package-assets] koffiPackageRoot, glmDir and targetPlatform are required",
    );
  }
  const sourceRoot = resolveKoffiRoot(koffiPackageRoot);
  const platformKey = koffiPlatformKey(targetPlatform);
  const sourceNativeDir = resolve(sourceRoot, "build", "koffi", platformKey);
  if (!existsSync(resolve(sourceNativeDir, "koffi.node"))) {
    throw new Error(
      `[koffi-package-assets] missing target native addon: ${sourceNativeDir}/koffi.node`,
    );
  }

  const targetRoot = resolve(glmDir, "node_modules", "koffi");
  rmSync(targetRoot, { recursive: true, force: true });
  mkdirSync(resolve(targetRoot, "build", "koffi", platformKey), { recursive: true });
  for (const file of ["index.js", "package.json", "index.d.ts"]) {
    cpSync(resolve(sourceRoot, file), resolve(targetRoot, file));
  }
  // MIT 许可证要求随二进制分发保留版权声明；上游包带 LICENSE.txt 时一并复制。
  if (existsSync(resolve(sourceRoot, "LICENSE.txt"))) {
    cpSync(resolve(sourceRoot, "LICENSE.txt"), resolve(targetRoot, "LICENSE.txt"));
  }
  cpSync(
    resolve(sourceNativeDir, "koffi.node"),
    resolve(targetRoot, "build", "koffi", platformKey, "koffi.node"),
  );
  return resolve(targetRoot, "build", "koffi", platformKey, "koffi.node");
}

/**
 * 检查安装包 resources/glm/node_modules/koffi 的入口与目标平台原生文件，
 * 返回问题描述列表（空数组表示通过）。校验的是 tcode.cjs 实际会解析到的位置。
 */
export function verifyStagedKoffi({ resourcesDir, targetPlatform }) {
  const platformKey = koffiPlatformKey(targetPlatform);
  const koffiRoot = resolve(resourcesDir, "glm", "node_modules", "koffi");
  const nativePath = resolve(koffiRoot, "build", "koffi", platformKey, "koffi.node");
  return existsSync(nativePath) && existsSync(resolve(koffiRoot, "index.js"))
    ? []
    : [`missing staged koffi runtime for ${platformKey}: ${nativePath}`];
}
