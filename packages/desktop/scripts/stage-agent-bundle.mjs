import { OFFICIAL_RUNTIME_PLUGIN_ASSETS } from "./official-runtime-plugin-assets.mjs";
import { stageCredentialKeyringSync } from "../../../scripts/stage-credential-keyring.mjs";
// Agent bundle 的暂存动作：把 apps/tcode-cli/packages/cli/dist/tcode.cjs 放进
// bundled-agents/<平台>/glm，并写 meta。
//
// dev 与打包**必须**用同一份暂存实现。
// 只有打包链（prepare-agent-node-bundle.mjs）会暂存是不够的，dev 链
// （scripts/build-desktop-agent-cli.mjs）不会；而 dev 未打包时的 agent 二进制由
// desktopRuntimeEnv.ts 的 resolveBundledTCodeAgentBinaryPath() 解析，候选**只有**
// bundled-agents/，没有 cli/dist/。于是 dev 一直跑着上一次打包时留下的那份 ——
// 实测陈旧 3 天，任何 agent CLI 侧改动在 dev 里静默不生效，排查时会把「改动没生效」
// 误判成「代码没起作用」。两边共用这一份，dev 与打包不可能再各自漂移。
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { cp, stat } from "node:fs/promises";
import { basename, resolve } from "node:path";
import { OFFICIAL_CONTENT_PLUGIN_ASSETS } from "./official-content-plugin-assets.mjs";
import {
  resolveKoffiTargetPlatform,
  stageKoffiIntoBundledAgents,
} from "./koffi-package-assets.mjs";

export const AGENT_BUNDLE_SOURCE_RELATIVE = "apps/tcode-cli/packages/cli/dist/tcode.cjs";
// adapters 包声明了 koffi 依赖；从它出发解析已安装的 koffi，与 Job Object 代码的依赖来源一致。
const KOFFI_PACKAGE_ROOT_RELATIVE = "apps/tcode-cli/packages/adapters";

export function resolveAgentBundlePaths({ repoRoot, platformKey }) {
  const glmDir = resolve(repoRoot, "packages", "desktop", "bundled-agents", platformKey, "glm");
  return {
    cliBundlePath: resolve(repoRoot, AGENT_BUNDLE_SOURCE_RELATIVE),
    glmDir,
    stagedBundlePath: resolve(glmDir, "tcode.cjs"),
    stagedMetaPath: resolve(glmDir, ".node-bundle-meta.json"),
  };
}

/**
 * 干净重建 glm 目录再拷贝。清空是刻意的：electron-builder 整目录拷贝
 * bundled-agents/<平台>/glm → resources/glm，本地工作树里上一次构建残留的原生二进制
 * （tcode-agent / tcode-acp 等）和旧 meta 会被一并打进安装包（CI 干净检出不会有，本地会）。
 */
export async function stageAgentBundle({ repoRoot, platformKey, log = console.log }) {
  const { cliBundlePath, glmDir, stagedBundlePath, stagedMetaPath } = resolveAgentBundlePaths({
    repoRoot,
    platformKey,
  });
  if (!existsSync(cliBundlePath)) {
    throw new Error(`[stage:agent-bundle] agent bundle 源产物不存在：${cliBundlePath}`);
  }
  rmSync(glmDir, { recursive: true, force: true });
  mkdirSync(glmDir, { recursive: true });
  copyFileSync(cliBundlePath, stagedBundlePath);
  // tcode.cjs 把 koffi 作为 external；Windows 的进程树托管（Job Object）依赖它。
  // 0.0.18 漏了这一步，安装包里没有 glm/node_modules，所有 MCP 进程树都退回逐条 taskkill。
  const koffiTarget = resolveKoffiTargetPlatform(platformKey);
  if (koffiTarget) {
    const nativePath = stageKoffiIntoBundledAgents({
      koffiPackageRoot: resolve(repoRoot, KOFFI_PACKAGE_ROOT_RELATIVE),
      glmDir,
      targetPlatform: koffiTarget,
    });
    log(`[stage:agent-bundle] staged koffi ${nativePath}`);
  }
  stageOfficialContentPlugins({ glmDir, repoRoot, log });
  await stageBundledSkills({ glmDir, repoRoot });
  stageCredentialKeyringSync({
    sourceRoot: resolve(repoRoot, "packages/shared"),
    targetRoot: glmDir,
    platformKey,
  });
  const meta = {
    runtime: "electron-node",
    entry: "tcode.cjs",
    platform: platformKey,
    source: AGENT_BUNDLE_SOURCE_RELATIVE,
  };
  writeFileSync(stagedMetaPath, `${JSON.stringify(meta, null, 2)}\n`, "utf8");
  log(`[stage:agent-bundle] staged ${stagedBundlePath}`);
  return { stagedBundlePath, stagedMetaPath };
}

// /workflow 从 tcode.cjs 旁直接读取技能文件，插件清单齐全也不能替代这三个文件。
const bundledSkillsRoot = "packages/bundled-skills/skills";
export const BUNDLED_SKILL_PATHS = ["SKILL.md", "patterns.md", "examples.md"].map(
  (name) => `${bundledSkillsRoot}/dynamic-workflows/${name}`,
);

function shouldCopyAgentAsset(path) {
  return (
    ![".DS_Store", ".venv", "__pycache__", "node_modules"].includes(basename(path)) &&
    !path.endsWith(".pyc")
  );
}

/** 暂存与成品共用相对路径，缺失、空文件或同名目录均阻止发布。 */
export async function verifyBundledSkills(glmDir) {
  for (const relativePath of BUNDLED_SKILL_PATHS) {
    const file = resolve(glmDir, relativePath);
    const info = await stat(file);
    if (!info.isFile() || info.size === 0) throw new Error(`内置技能文件无效：${file}`);
  }
}

/** 每次重建桌面或远端 Agent 目录时，从同一份源码复制内置技能。 */
export async function stageBundledSkills({ repoRoot, glmDir }) {
  await cp(
    resolve(repoRoot, "apps/tcode-cli", bundledSkillsRoot),
    resolve(glmDir, bundledSkillsRoot),
    {
      recursive: true,
      filter: shouldCopyAgentAsset,
    },
  );
  await verifyBundledSkills(glmDir);
}

const OFFICIAL_CONTENT_PLUGIN_PACKAGES = [
  ...OFFICIAL_RUNTIME_PLUGIN_ASSETS,
  ...OFFICIAL_CONTENT_PLUGIN_ASSETS,
];

const OFFICIAL_CONTENT_PLUGIN_TOP_LEVELS = new Set([
  ".claude-plugin",
  ".mcp.json",
  ".tcode-plugin",
  "README.md",
  "package.json",
  "agents",
  "commands",
  "docs",
  "dist",
  "hooks",
  "output-styles",
  "references",
  "scripts",
  "skills",
  "templates",
]);

/** 复制同一固定资产表中的插件本体；本地/远端构建共用，不决定运行时准入或启停。 */
export function stageOfficialContentPlugins({ glmDir, repoRoot, log = console.log }) {
  for (const plugin of OFFICIAL_CONTENT_PLUGIN_PACKAGES) {
    const sourceRoot = resolve(repoRoot, plugin.relativePath);
    const targetRoot = resolve(glmDir, plugin.stagedPath);
    if (!existsSync(resolve(sourceRoot, ".tcode-plugin", "plugin.json"))) {
      throw new Error(`[stage:agent-bundle] missing official content plugin: ${sourceRoot}`);
    }
    mkdirSync(targetRoot, { recursive: true });
    for (const entryName of OFFICIAL_CONTENT_PLUGIN_TOP_LEVELS) {
      const sourcePath = resolve(sourceRoot, entryName);
      if (!existsSync(sourcePath)) continue;
      cpSync(sourcePath, resolve(targetRoot, entryName), {
        recursive: true,
        dereference: true,
        filter: shouldCopyAgentAsset,
      });
    }
    for (const relativePath of [
      ...(plugin.requiredSeedPaths ?? []),
      ...(plugin.requiredRuntimePaths ?? []),
    ]) {
      const stagedPath = resolve(targetRoot, ...relativePath.split("/"));
      if (!existsSync(stagedPath) || !statSync(stagedPath).isFile()) {
        throw new Error(`[stage:agent-bundle] missing staged plugin file: ${stagedPath}`);
      }
    }
    log(`[stage:agent-bundle] staged ${plugin.stagedPath}`);
  }
}
