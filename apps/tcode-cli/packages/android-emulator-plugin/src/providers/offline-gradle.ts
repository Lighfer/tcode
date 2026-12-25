import { access, readFile, readdir } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { findTool } from "./sdk.js";

/** 只返回已解压的 wrapper 对应 Gradle；不执行可能下载发行版的 wrapper 引导程序。 */
export async function cachedGradle(root: string): Promise<string | undefined> {
  let properties: string;
  try {
    properties = await readFile(
      path.join(root, "gradle/wrapper/gradle-wrapper.properties"),
      "utf8",
    );
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
  const archive = properties.match(/^distributionUrl\s*=.*\/(gradle-[\d.]+)-(?:bin|all)\.zip\s*$/m);
  if (!archive) return undefined;
  const version = archive[1]!;
  const distribution = archive[0]!.match(/(gradle-[\d.]+-(?:bin|all))\.zip/)!;
  const base = path.join(
    process.env.GRADLE_USER_HOME || path.join(homedir(), ".gradle"),
    "wrapper/dists",
    distribution[1]!,
  );
  let entries;
  try {
    entries = await readdir(base, { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
    const executable = path.join(
      base,
      entry.name,
      version,
      "bin",
      process.platform === "win32" ? "gradle.bat" : "gradle",
    );
    try {
      await access(executable);
      return executable;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  }
  return undefined;
}

/** 返回可离线使用的 Gradle：优先匹配已解压的 wrapper 发行版，其次受控路径中的本地 gradle。 */
export async function offlineGradle(root: string): Promise<string | undefined> {
  const cached = await cachedGradle(root);
  if (cached) return cached;
  return findTool("gradle");
}
