import { createHash } from "node:crypto";
import { gzip, gunzip } from "node:zlib";
import { promisify } from "node:util";
import {
  hubSkillManifestSchema,
  hubSkillPathSchema,
  HUB_SKILL_MAX_ARCHIVE_BYTES,
  HUB_SKILL_MAX_CONTENT_BYTES,
  type HubSkillManifest,
} from "../hub-skills.js";

export interface HubSkillFile {
  path: string;
  data: string;
  sha256: string;
}
export interface HubSkillPackage {
  manifest: HubSkillManifest;
  files: HubSkillFile[];
}
export const skillDigest = (bytes: Uint8Array | string) =>
  createHash("sha256").update(bytes).digest("hex");

export function validateHubSkillPackage(value: unknown): HubSkillPackage {
  if (!value || typeof value !== "object") throw new Error("离线包格式无效");
  const raw = value as HubSkillPackage;
  const manifest = hubSkillManifestSchema.parse(raw.manifest);
  if (!Array.isArray(raw.files) || raw.files.length < 1 || raw.files.length > 20000)
    throw new Error("离线包文件数量无效");
  const paths = new Set<string>();
  let total = 0;
  for (const file of raw.files) {
    const path = hubSkillPathSchema.parse(file.path);
    if (paths.has(path.toLowerCase())) throw new Error("离线包包含重复路径");
    paths.add(path.toLowerCase());
    if (typeof file.data !== "string" || !/^[A-Za-z0-9+/]*={0,2}$/u.test(file.data))
      throw new Error("离线包文件编码无效");
    const bytes = Buffer.from(file.data, "base64");
    total += bytes.length;
    if (total > HUB_SKILL_MAX_CONTENT_BYTES || bytes.toString("base64") !== file.data)
      throw new Error("离线包大小或编码无效");
    if (skillDigest(bytes) !== file.sha256) throw new Error("离线包文件校验失败");
  }
  for (const path of paths) {
    const parts = path.split("/");
    for (let i = 1; i < parts.length; i++)
      if (paths.has(parts.slice(0, i).join("/"))) throw new Error("离线包文件与目录冲突");
  }
  if (!paths.has(`${manifest.skillRoot}/SKILL.md`.toLowerCase()))
    throw new Error("离线包缺少 SKILL.md");
  for (const path of Object.values(manifest.runtimes))
    if (!paths.has(path.toLowerCase())) throw new Error("离线包缺少运行时");
  for (const dependency of manifest.dependencies) {
    const prefix = dependency.path.toLowerCase();
    if (![...paths].some((path) => path === prefix || path.startsWith(prefix + "/")))
      throw new Error("离线包缺少依赖文件");
  }
  if (!raw.files.some((file) => file.path.startsWith(manifest.pluginRoot + "/")))
    throw new Error("离线包缺少源文件目录");
  return { manifest, files: raw.files };
}

export async function encodeHubSkillPackage(value: HubSkillPackage): Promise<Buffer> {
  const bytes = await promisify(gzip)(JSON.stringify(validateHubSkillPackage(value)), { level: 6 });
  if (bytes.length > HUB_SKILL_MAX_ARCHIVE_BYTES) throw new Error("离线包过大");
  return bytes;
}
export async function decodeHubSkillPackage(bytes: Uint8Array): Promise<HubSkillPackage> {
  if (bytes.length > HUB_SKILL_MAX_ARCHIVE_BYTES) throw new Error("离线包过大");
  const json = await promisify(gunzip)(bytes, {
    maxOutputLength: HUB_SKILL_MAX_CONTENT_BYTES * 1.5,
  });
  return validateHubSkillPackage(JSON.parse(json.toString("utf8")));
}

/** 禁止客户端下载被重定向到外网；响应体逐块限制，不能只信任 Content-Length。 */
export async function readHubSkillResponse(
  response: Response,
  limit = HUB_SKILL_MAX_ARCHIVE_BYTES,
): Promise<Buffer> {
  if (!response.ok || !response.body) throw new Error(`技能下载失败（HTTP ${response.status}）`);
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const next = await reader.read();
      if (next.done) break;
      size += next.value.length;
      if (size > limit) throw new Error("技能响应超过限制");
      chunks.push(next.value);
    }
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks);
}
