import { realpathSync } from "node:fs";
/** 技能禁用覆盖保留原路径与真实路径，Windows只规范化比较所需大小写。 */
export function safeRealpathSync(path: string): string | undefined {
  try {
    return realpathSync(path);
  } catch {
    return undefined;
  }
}

export function normalizeSkillOverridePath(path: string): string {
  return process.platform === "win32" ? path.toLowerCase() : path;
}
