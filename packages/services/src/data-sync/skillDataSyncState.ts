import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { DataSyncImportResultItem, SkillDataSyncPayload } from "@tcode/shared";
import { updateJsonObjectFile } from "#src/fs/atomicFileUtils.js";
import { createServiceLogger } from "#src/logger/serviceLogger.js";

import {
  collectUserSkillCandidates,
  getUserZcodeSkillRoot,
  normalizeSkillNameKey,
  resolveUserHomeDir,
} from "#src/skill-sync/skillSyncService.js";

import { hasSymlinkWithin, isPathWithin } from "./directoryContent.js";
import { errorMessage } from "./syncUtils.js";
import {
  ownedImportFailure,
  type OwnedDirectoryImportReceipt,
} from "#src/fs/ownedDirectoryImport.js";

export const logger = createServiceLogger("skill-data-sync");

export const SKILL_FILE_NAME = "SKILL.md";
const SKILL_META_FILE_NAME = "_meta.json";

export interface ResolvedUserSkill {
  key: string;
  name: string;
  description: string;
  directoryName: string;
  /** 技能目录（可能是软链路径）。 */
  directoryPath: string;
  skillFilePath: string;
  location: "tcode" | "agents";
  /** 技能目录或其位于技能根以内的上级目录是软链。 */
  isSymlink: boolean;
}

export function getCliConfigPath(): string {
  return join(resolveUserHomeDir(), ".tcode", "cli", "config.json");
}

function normalizeSkillConfigPath(path: string): string {
  return path.replaceAll("\\", "/");
}

/** 按归一化name对齐的用户级技能；同名保留候选排序中的第一项（`.tcode`优先）。 */
export async function resolveUserSkills(): Promise<Map<string, ResolvedUserSkill>> {
  const zcodeRoot = getUserZcodeSkillRoot();
  const result = new Map<string, ResolvedUserSkill>();
  for (const candidate of await collectUserSkillCandidates()) {
    const key = normalizeSkillNameKey(candidate.name);
    if (result.has(key)) continue;
    const directoryPath = dirname(candidate.path);
    const location = isPathWithin(zcodeRoot, directoryPath) ? "tcode" : "agents";
    result.set(key, {
      key,
      name: candidate.name,
      description: candidate.description,
      directoryName: candidate.directoryName,
      directoryPath,
      skillFilePath: candidate.path,
      location,
      isSymlink: location === "tcode" ? await hasSymlinkWithin(zcodeRoot, directoryPath) : false,
    });
  }
  return result;
}

/** 只读展示：config.json 损坏时按空配置处理。写入走 updateJsonObjectFile。 */
export async function readSkillEnabledOverrides(): Promise<Record<string, unknown>> {
  try {
    const parsed = JSON.parse(await readFile(getCliConfigPath(), "utf-8")) as unknown;
    const skills =
      parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>).skills : undefined;
    return skills && typeof skills === "object" ? (skills as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export function isSkillEnabled(overrides: Record<string, unknown>, skillFilePath: string): boolean {
  const override = overrides[normalizeSkillConfigPath(skillFilePath)];
  return !(
    override &&
    typeof override === "object" &&
    (override as Record<string, unknown>).enable === false
  );
}

/** 版本只取技能商店安装元数据（_meta.json），没有时不比较版本。 */
export async function readSkillStoreVersion(directoryPath: string): Promise<string | undefined> {
  try {
    const parsed = JSON.parse(
      await readFile(join(directoryPath, SKILL_META_FILE_NAME), "utf-8"),
    ) as unknown;
    const version =
      parsed && typeof parsed === "object"
        ? (parsed as Record<string, unknown>).version
        : undefined;
    return typeof version === "string" && version.trim() ? version.trim() : undefined;
  } catch {
    return undefined;
  }
}

/** 本次导入中已写入目标端的技能：来源相对目录（`/` 分隔）→ 目标端落位目录。 */
export interface PlacedSkill {
  directoryName: string;
  path: string;
  ownership: OwnedDirectoryImportReceipt;
}

/** 导入过程的私有结果；收据只在本次方法调用中使用，返回RPC前剥离。 */
export type SkillImportResult = DataSyncImportResultItem & {
  createdPath?: string;
  ownership?: OwnedDirectoryImportReceipt;
};

export function directoryDepth(directoryName: string | undefined): number {
  return directoryName ? directoryName.split("/").length : 0;
}

/** 来源目录包含 `directoryName` 的最近一个已落位技能。 */
export function findPlacedAncestor(
  placed: readonly PlacedSkill[],
  directoryName: string,
): PlacedSkill | undefined {
  let nearest: PlacedSkill | undefined;
  for (const candidate of placed) {
    if (
      directoryName.startsWith(`${candidate.directoryName}/`) &&
      (!nearest || candidate.directoryName.length > nearest.directoryName.length)
    ) {
      nearest = candidate;
    }
  }
  return nearest;
}

/** 同一端内目录包含 `skill` 目录的最近一个技能（列表的 parentKey）。 */
export function findParentSkill(
  skill: ResolvedUserSkill,
  skills: readonly ResolvedUserSkill[],
): ResolvedUserSkill | undefined {
  let nearest: ResolvedUserSkill | undefined;
  for (const other of skills) {
    if (
      other !== skill &&
      isPathWithin(other.directoryPath, skill.directoryPath) &&
      (!nearest || isPathWithin(nearest.directoryPath, other.directoryPath))
    ) {
      nearest = other;
    }
  }
  return nearest;
}

/**
 * 启用状态：新建项带上来源的启用状态，键换算为目标端 SKILL.md 路径；更新项不动，保留目标端状态。
 * config.json 写入失败（例如文件损坏）时删除需要写状态的新建项目录并标为失败，避免远端出现状态不对的技能。
 *
 * 修复：原来只给来源禁用的新建项写 `{ enable: false }`；目标端同路径残留的 `enable:false`（例如以前删除的
 * 技能留下的）不清除，来源启用的新建项在远端仍是禁用，列表哈希不含启用状态，还显示「已同步」。
 * 现在与 subagentDataSync 一致：先读目标端当前 override，只处理来源状态与目标状态不一致的新建项
 * （来源禁用→写 `{ enable: false }`；来源启用→删除该 key，开启态不落盘，见 skillsService 的 writeSkillEnabledMap）。
 * 来源启用且没有残留的新建项不写 config：文件损坏时按全部启用读取，这些项照常新建。
 */
export async function applyCreatedEnabledState(
  results: SkillImportResult[],
  payloadByKey: Map<string, SkillDataSyncPayload["items"][number]>,
): Promise<void> {
  const overrides = await readSkillEnabledOverrides();
  const entries = results.flatMap((result) => {
    if (result.status !== "created" || !result.createdPath) return [];
    const skillFilePath = join(result.createdPath, SKILL_FILE_NAME);
    const disabled = payloadByKey.get(result.key)?.enabled === false;
    return disabled === !isSkillEnabled(overrides, skillFilePath)
      ? []
      : [{ result, configKey: normalizeSkillConfigPath(skillFilePath), disabled }];
  });
  if (entries.length === 0) return;
  try {
    await updateJsonObjectFile(getCliConfigPath(), (config) => {
      const next = { ...config };
      const skills =
        config.skills && typeof config.skills === "object" && !Array.isArray(config.skills)
          ? { ...(config.skills as Record<string, unknown>) }
          : {};
      for (const { configKey, disabled } of entries) {
        if (disabled) skills[configKey] = { enable: false };
        else delete skills[configKey];
      }
      if (Object.keys(skills).length > 0) next.skills = skills;
      else delete next.skills;
      return next;
    });
  } catch (error) {
    const removed = entries.map(({ result }) => result.createdPath!);
    for (const { result } of entries) {
      // createdPath只由本次已发布项或其祖先收据产生，回滚仅限定该子目录的本次字节。
      const conflicts = await result.ownership!.rollback(result.createdPath!);
      result.status = "failed";
      result.error = ownedImportFailure(error, conflicts).message;
    }
    // 随被删除的上级目录一起写入的下级新建项，文件也已不在，同样标为失败。
    for (const result of results) {
      if (
        result.status === "created" &&
        result.createdPath &&
        removed.some((path) => isPathWithin(path, result.createdPath!))
      ) {
        result.status = "failed";
        result.error = errorMessage(error);
      }
    }
  }
}
