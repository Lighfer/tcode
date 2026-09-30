import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import {
  decodeTCodeBuiltinRelease,
  encodeTCodeBuiltinRelease,
  serializeTCodeBuiltinRelease,
  type TCodeBuiltinRelease,
} from "@tcode/provider-node";
import type { HubPaths } from "../config.js";

/** invalid：文件本身不合法；conflict：与已发布版本的 revision 规则冲突。 */
export class CatalogError extends Error {
  constructor(
    message: string,
    readonly kind: "invalid" | "conflict" = "invalid",
  ) {
    super(message);
  }
}

interface PublishOutcome {
  outcome: "published" | "unchanged";
  revision: number;
  /** 发布前已发布的 revision；此前未发布时为 null。 */
  previousRevision: number | null;
}

interface PublishedCatalog {
  revision: number;
  templates: Array<{ id: string; name: string }>;
  providerIds: string[];
  modelRuleCount: number;
  sizeBytes: number;
  updatedAt: number;
}

export type PublishedState =
  | { kind: "missing" }
  | { kind: "invalid"; reason: string }
  | { kind: "published"; catalog: PublishedCatalog };

interface EncodedRelease {
  config: {
    providerConfigRules: {
      templateRules: Array<{ templateId: string; templateNameMap?: Record<string, string> }>;
      providerRules: Array<{ providerId: string }>;
    };
    modelConfigRules: Record<string, unknown[]>;
  };
}

/** zod 校验错误逐条给出字段路径，便于管理员定位发布文件中的问题。 */
function describeDecodeError(error: unknown): string {
  const issues = (error as { issues?: Array<{ path: PropertyKey[]; message: string }> }).issues;
  if (Array.isArray(issues) && issues.length > 0) {
    return issues
      .slice(0, 5)
      .map((issue) => `${issue.path.map(String).join(".") || "根"}: ${issue.message}`)
      .join("；");
  }
  return error instanceof Error ? error.message : String(error);
}

function decodeRelease(text: string, label: string): TCodeBuiltinRelease {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new CatalogError(`${label}不是合法 JSON`);
  }
  try {
    return decodeTCodeBuiltinRelease(json);
  } catch (error) {
    throw new CatalogError(`${label}不符合内置模型目录格式: ${describeDecodeError(error)}`);
  }
}

async function readPublishedText(paths: HubPaths): Promise<string | null> {
  try {
    return await readFile(paths.builtinReleaseFile, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

/** 已发布文件被手工改坏时按未发布处理，允许直接用新版本覆盖修复。 */
function tryDecodePublished(text: string | null): TCodeBuiltinRelease | null {
  if (text === null) return null;
  try {
    return decodeRelease(text, "已发布文件");
  } catch {
    return null;
  }
}

/**
 * 发布内置模型目录。客户端只应用 revision 高于自身已有版本的目录，且同 revision 不同内容会被拒绝，
 * 因此 Hub 在发布时执行同样的约束：revision 不得回退，同 revision 必须内容一致。
 * 写入的是规范化编码，与客户端落盘的缓存格式一致。
 */
export async function publishBuiltinRelease(
  paths: HubPaths,
  text: string,
): Promise<PublishOutcome> {
  const next = decodeRelease(text, "发布文件");
  const current = tryDecodePublished(await readPublishedText(paths));
  const previousRevision = current?.revision ?? null;

  if (current && next.revision < current.revision) {
    throw new CatalogError(
      `revision ${next.revision} 低于已发布的 ${current.revision}，客户端只应用更高的版本，请递增 revision`,
      "conflict",
    );
  }
  if (current && next.revision === current.revision) {
    if (serializeTCodeBuiltinRelease(next) === serializeTCodeBuiltinRelease(current)) {
      return { outcome: "unchanged", revision: next.revision, previousRevision };
    }
    throw new CatalogError(
      `revision ${next.revision} 已发布且内容不同，客户端会拒绝同 revision 的不同内容，请递增 revision`,
      "conflict",
    );
  }

  await mkdir(dirname(paths.builtinReleaseFile), { recursive: true });
  const temporaryFile = `${paths.builtinReleaseFile}.tmp`;
  await writeFile(temporaryFile, JSON.stringify(encodeTCodeBuiltinRelease(next), null, 2), "utf8");
  await rename(temporaryFile, paths.builtinReleaseFile);
  return { outcome: "published", revision: next.revision, previousRevision };
}

/** 取消发布：客户端下次刷新拿不到下载地址，继续使用自身已有的目录。返回此前是否已发布。 */
export async function removePublishedRelease(paths: HubPaths): Promise<boolean> {
  const existed = (await readPublishedText(paths)) !== null;
  await rm(paths.builtinReleaseFile, { force: true });
  return existed;
}

export async function describePublishedRelease(paths: HubPaths): Promise<PublishedState> {
  const text = await readPublishedText(paths);
  if (text === null) return { kind: "missing" };
  let release: TCodeBuiltinRelease;
  try {
    release = decodeRelease(text, "已发布文件");
  } catch (error) {
    return { kind: "invalid", reason: (error as Error).message };
  }
  const { providerConfigRules, modelConfigRules } = (
    encodeTCodeBuiltinRelease(release) as EncodedRelease
  ).config;
  return {
    kind: "published",
    catalog: {
      revision: release.revision,
      templates: providerConfigRules.templateRules.map((rule) => ({
        id: rule.templateId,
        name: rule.templateNameMap?.["zh-CN"] ?? rule.templateId,
      })),
      providerIds: providerConfigRules.providerRules.map((rule) => rule.providerId),
      modelRuleCount: Object.values(modelConfigRules).reduce((sum, rules) => sum + rules.length, 0),
      sizeBytes: Buffer.byteLength(text),
      updatedAt: (await stat(paths.builtinReleaseFile)).mtimeMs,
    },
  };
}
