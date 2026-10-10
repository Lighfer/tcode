import { readFile, realpath, readdir, readlink } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, resolve, delimiter, relative, isAbsolute } from "node:path";
import { hubSkillManifestSchema } from "../hub-skills.js";

async function context(directory: string) {
  const canonical = await realpath(directory);
  let root = canonical;
  for (let depth = 0; depth < 10; depth++) {
    try {
      const record = JSON.parse(await readFile(join(root, ".tcode-offline-skill.json"), "utf8"));
      const manifest = hubSkillManifestSchema.parse(record.manifest);
      if (resolve(root, manifest.skillRoot) !== canonical) return null;
      return { root, manifest };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") return null;
    }
    const parent = dirname(root);
    if (parent === root) return null;
    root = parent;
  }
  return null;
}

function within(root: string, candidate: string): boolean {
  const path = relative(root, candidate);
  return path === "" || (!path.startsWith("..") && !isAbsolute(path));
}

/** 版本切换只改变链接目标，禁用状态不能因此变成默认启用。 */
export function hubSkillIdentityPath(sourcePath: string, canonicalPath: string): string {
  const home = process.env.HOME?.trim() || process.env.USERPROFILE?.trim() || homedir();
  return within(resolve(home, ".tcode", "hub-skills", "versions"), canonicalPath)
    ? sourcePath
    : canonicalPath;
}

/** 仅改变加载时的上下文变量与环境提示，不改动上游技能文件。 */
export async function resolveHubSkillContent(directory: string, content: string): Promise<string> {
  const home = process.env.HOME?.trim() || process.env.USERPROFILE?.trim() || homedir();
  const owned = resolve(home, ".tcode", "hub-skills", "versions");
  const canonical = await realpath(directory);
  if (!within(owned, canonical)) return content;
  const installed = await context(directory);
  if (!installed) return content;
  const { root, manifest } = installed;
  const pluginRoot = join(root, manifest.pluginRoot).replaceAll("\\", "/");
  const runtimes = Object.entries(manifest.runtimes).map(
    ([name, path]) => `${name}: ${join(root, path).replaceAll("\\", "/")}`,
  );
  return [
    "本技能已由内网 Hub 完整安装。使用下列本地运行时的绝对路径执行，不运行联网安装或更新命令。",
    ...runtimes,
    `技能依赖根目录：${pluginRoot}`,
    "",
    content.replace(/\$\{CLAUDE_PLUGIN_ROOT\}/gu, () => pluginRoot),
  ].join("\n");
}

/** 每次工具执行前读取激活链接，已运行的 Agent 也能立即使用新安装的运行时。 */
export async function applyHubSkillRuntimeEnv(env: NodeJS.ProcessEnv): Promise<NodeJS.ProcessEnv> {
  const home = env.HOME?.trim() || env.USERPROFILE?.trim() || homedir();
  const skills = join(home, ".tcode", "skills");
  const owned = resolve(home, ".tcode", "hub-skills", "versions");
  const entries = await readdir(skills, { withFileTypes: true }).catch(() => []);
  const paths: string[] = [];
  for (const entry of entries) {
    if (!entry.isSymbolicLink() || entry.name.startsWith(".")) continue;
    const directory = join(skills, entry.name);
    const target = await readlink(directory).catch(() => null);
    if (!target || !within(owned, resolve(dirname(directory), target))) continue;
    const canonical = await realpath(directory).catch(() => null);
    if (!canonical || !within(owned, canonical)) continue;
    const value = await context(directory);
    if (!value) continue;
    for (const file of Object.values(value.manifest.runtimes))
      paths.push(dirname(join(value.root, file)));
  }
  // 上游自带的自动更新检查不属于用户显式请求；即使安装记录暂不可读，也保持关闭。
  if (!paths.length) return { ...env, ARCHIFY_UPDATE_CHECK_DISABLED: "1" };
  const result = { ...env };
  const pathKey = Object.keys(env).find((key) => key.toLowerCase() === "path") ?? "PATH";
  result[pathKey] = [env[pathKey] ?? "", ...new Set(paths)].filter(Boolean).join(delimiter);
  result.ARCHIFY_UPDATE_CHECK_DISABLED = "1";
  return result;
}
