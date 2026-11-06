import { homedir } from "node:os";
import { join } from "node:path";

/** 设置保存与 Agent 读取共用同一路径；显式 HOME 优先于 USERPROFILE，空白值使用系统目录。 */
export function getAgentUserInstructionsFilePath(env: NodeJS.ProcessEnv = process.env): string {
  const home = env.HOME?.trim() || env.USERPROFILE?.trim() || homedir();
  return join(home, ".tcode", "AGENTS.md");
}
