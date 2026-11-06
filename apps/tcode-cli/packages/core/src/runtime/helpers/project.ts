import { createProjectId } from "../deps.js";
import type { ProjectId } from "../deps.js";
import { createHash } from "node:crypto";
import { posix, win32 } from "node:path";

/** 顶层绑定优先，兼容旧memory-only不透明隔离键；显式记忆namespace不因解析而被覆盖。 */
export function resolveWorkspaceBindingIdentity(config: {
  workspaceIdentity?: string;
  memory?: { workspaceIdentity?: string };
}): string | undefined {
  return config.workspaceIdentity?.trim() || config.memory?.workspaceIdentity?.trim() || undefined;
}

export function titleFromInput(input: string): string {
  const compact = input.trim().replace(/\s+/g, " ");
  if (!compact) return "Untitled session";
  return compact.length <= 60 ? compact : `${compact.slice(0, 57)}...`;
}

export function slugify(value: string): string {
  const slug = value
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "session";
}

/** 项目身份使用完整既有identity或规范路径；可读slug不能作为授权唯一键。 */
export function projectIdFromDirectory(
  directory: string,
  workspaceIdentity?: string,
  platform: NodeJS.Platform = process.platform,
): ProjectId {
  const identity = workspaceIdentity?.trim();
  const path = (platform === "win32" ? win32 : posix).resolve(directory);
  const key = identity || (platform === "win32" ? path.toLowerCase() : path);
  return createProjectId(`v2_${createHash("sha256").update(key).digest("hex")}`);
}
