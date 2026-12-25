import { createHash } from "node:crypto";
import {
  BUILT_IN_MODEL_DEFAULTS_REVISION,
  BUILT_IN_SUBAGENT_NAMES,
  createAgentStateId,
  modelSelectionSchema,
  parseBuiltInModelInheritParent,
  type BuiltInSubagentModelSelectionOverrides,
  type BuiltInSubagentName,
  type DataSyncImportItem,
  type DataSyncImportResultItem,
  type ModelSelection,
  type SubagentDataSyncPayload,
} from "@tcode/shared";
import { migrateSubagentStateFile } from "@tcode/shared/node";
import { readJsonObjectFileForUpdate, updateJsonObjectFile } from "#src/fs/atomicFileUtils.js";
import { normalizeSubagentModelSelection } from "#src/subagents/subagentModelSelection.js";
import { resolveSubagentStateFile } from "#src/subagents/subagentStorage.js";
import { normalizeBuiltInSelectionOverrides } from "#src/subagents/subagentsService.js";
import { errorMessage, stableStringify } from "./syncUtils.js";

/** 内置智能体模型覆盖行的对齐 key：状态 ID 带 `built-in:` 前缀，不会与用户子智能体的 key 相同。 */
export function toBuiltInOverrideKey(name: BuiltInSubagentName): string {
  return createAgentStateId({ name, scope: "built-in", source: "built-in" });
}

export const BUILT_IN_OVERRIDE_KEYS = new Set(BUILT_IN_SUBAGENT_NAMES.map(toBuiltInOverrideKey));

export type ResolvedBuiltInOverride = SubagentDataSyncPayload["builtInModelOverrides"][number] & {
  hash: string;
};

/** 默认项不参与同步。具体模型优先于同名的跟随标记，与设置和运行时读取规则一致。 */
export function resolveBuiltInOverrides(
  overrides: BuiltInSubagentModelSelectionOverrides,
  inheritParent: readonly BuiltInSubagentName[],
): Map<string, ResolvedBuiltInOverride> {
  const resolved = new Map<string, ResolvedBuiltInOverride>();
  for (const name of BUILT_IN_SUBAGENT_NAMES) {
    const modelSelection = normalizeSubagentModelSelection(overrides[name]);
    if (!modelSelection && !inheritParent.includes(name)) continue;
    const key = toBuiltInOverrideKey(name);
    // 具体模型沿用旧摘要，避免升级后两端同一配置被标成差异。
    const value = modelSelection ?? { inheritParentModel: true };
    resolved.set(key, {
      key,
      name,
      ...(modelSelection ? { modelSelection } : { inheritParentModel: true }),
      hash: createHash("sha256").update(stableStringify(value)).digest("hex"),
    });
  }
  return resolved;
}

interface BuiltInOverrideCandidate {
  item: DataSyncImportItem;
  name: BuiltInSubagentName;
  /** 已校验的候选项中，未指定具体模型意味着显式跟随主模型。 */
  selection: ModelSelection | undefined;
}

/** 在状态文件内容上逐项核对目标端当前值；没有项通过核对时 changed 为 false。 */
function planBuiltInOverrideImport(
  state: Record<string, unknown>,
  candidates: readonly BuiltInOverrideCandidate[],
): { results: DataSyncImportResultItem[]; next: Record<string, unknown>; changed: boolean } {
  const inheritParent = parseBuiltInModelInheritParent(state.builtInModelInheritParent);
  const current = resolveBuiltInOverrides(
    normalizeBuiltInSelectionOverrides(state.builtInModelSelectionOverrides),
    inheritParent,
  );
  const inherit = new Set(inheritParent);
  const raw = state.builtInModelSelectionOverrides;
  const overrides: Record<string, unknown> =
    raw && typeof raw === "object" && !Array.isArray(raw) ? { ...raw } : {};
  const results = candidates.map(({ item, name, selection }): DataSyncImportResultItem => {
    const existing = current.get(item.key);
    const conflict =
      item.mode === "createOnly"
        ? Boolean(existing)
        : !existing || !item.expectedTargetHash || existing.hash !== item.expectedTargetHash;
    if (conflict) return { key: item.key, status: "conflict" };
    if (selection) {
      overrides[name] = selection;
      inherit.delete(name);
    } else {
      delete overrides[name];
      inherit.add(name);
    }
    return { key: item.key, status: item.mode === "createOnly" ? "created" : "updated" };
  });
  return {
    results,
    next: {
      ...state,
      // 空目标没有可供迁移的状态文件，首次导入也要写入修订号。
      builtInModelDefaultsRevision:
        state.builtInModelDefaultsRevision ?? BUILT_IN_MODEL_DEFAULTS_REVISION,
      builtInModelSelectionOverrides: overrides,
      builtInModelInheritParent: parseBuiltInModelInheritParent([...inherit]),
    },
    changed: results.some((result) => result.status !== "conflict"),
  };
}

/**
 * 内置智能体模型覆盖的导入：迁移后逐项核对目标端当前值，
 * 只写通过核对的项；禁用状态、插件覆盖和未知字段原样保留。没有项通过核对时不写文件。
 */
export async function importBuiltInModelOverrides(
  items: DataSyncImportItem[],
  payload: SubagentDataSyncPayload["builtInModelOverrides"],
): Promise<DataSyncImportResultItem[]> {
  if (items.length === 0) return [];
  const payloadByKey = new Map(payload.map((item) => [item.key, item]));
  const results = new Map<string, DataSyncImportResultItem>();
  const candidates: BuiltInOverrideCandidate[] = [];
  for (const item of items) {
    const payloadItem = payloadByKey.get(item.key);
    // 跨端载荷只能表达一种选择。无效的具体模型不能降级为跟随主模型。
    const follow =
      payloadItem?.inheritParentModel === true && payloadItem.modelSelection === undefined;
    const selection =
      payloadItem?.inheritParentModel === undefined
        ? modelSelectionSchema.safeParse(payloadItem?.modelSelection).data
        : undefined;
    if (
      !payloadItem ||
      (!selection && !follow) ||
      !BUILT_IN_SUBAGENT_NAMES.includes(payloadItem.name) ||
      toBuiltInOverrideKey(payloadItem.name) !== item.key
    ) {
      results.set(item.key, {
        key: item.key,
        status: "failed",
        error: "built-in subagent model override is missing or invalid in the sync payload",
      });
      continue;
    }
    candidates.push({
      item,
      name: payloadItem.name,
      selection: normalizeSubagentModelSelection(selection),
    });
  }
  if (candidates.length > 0) {
    const stateFile = await resolveSubagentStateFile();
    try {
      await migrateSubagentStateFile(stateFile);
      let planned = planBuiltInOverrideImport(
        await readJsonObjectFileForUpdate(stateFile),
        candidates,
      );
      if (planned.changed) {
        await updateJsonObjectFile(stateFile, (state) => {
          planned = planBuiltInOverrideImport(state, candidates);
          return planned.next;
        });
      }
      for (const result of planned.results) results.set(result.key, result);
    } catch (error) {
      for (const { item } of candidates) {
        results.set(item.key, { key: item.key, status: "failed", error: errorMessage(error) });
      }
    }
  }
  return items.map((item) => results.get(item.key)!);
}
