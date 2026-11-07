import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

/**
 * 已安装插件登记的完整性封印（规格见 apps/tcode-cli/packages/adapters/src/plugins/installed-integrity.spec.md）。
 *
 * 本模块是封印算法与读取规则的唯一所有者：写入方（适配层安装器）与读取方（适配层发现、
 * 桌面宿主的技能 / 命令 / 子代理列表）都从这里取，避免各自实现出不同的“已安装”口径。
 * 同步版本供适配层使用，异步版本供 services 使用。
 */

/** 登记文件顶层的封印版本；存在即表示其中每条记录都必须通过校验。 */
export const INSTALLED_INTEGRITY_VERSION = 1;

const INTEGRITY_PREFIX = "tcode-installed-plugin/v1";

/** 与加载器、安装器相同的清单优先级。 */
const MANIFEST_RELATIVE_PATHS = [
  join(".tcode-plugin", "plugin.json"),
  join(".zcode-plugin", "plugin.json"),
  join(".claude-plugin", "plugin.json"),
  join(".codex-plugin", "plugin.json"),
];

/** 封印只依赖 id、版本与清单内容，不关心登记记录的其它字段。 */
interface SealableRecord {
  id: string;
  version: string;
}

interface VerifiableRecord extends SealableRecord {
  integrity?: string;
}

type IntegrityComputation = { integrity: string } | { reason: string };

type IntegrityVerdict = { trusted: true } | { trusted: false; reason: string };

export interface RejectedRecord<T> {
  record: T;
  reason: string;
}

interface TrustedPartition<T> {
  trusted: T[];
  rejected: RejectedRecord<T>[];
}

/**
 * 计算封印：固定前缀、插件 id、版本和清单文件内容摘要，以换行连接后再取 SHA-256。
 *
 * 清单取安装完成后缓存目录里的实际文件；清单缺失或读取失败时返回原因，由调用方决定是中止安装还是排除记录。
 * 该摘要没有只有安装器知道的密钥，只能发现手写记录、记录字段被改和清单被替换，
 * 不覆盖插件目录里的其它文件，也不能阻止读懂算法并重算摘要的本机进程。
 */
export function computeInstalledPluginIntegrity(
  record: SealableRecord,
  rootPath: string,
): IntegrityComputation {
  const manifestPath = findManifestPathSync(rootPath);
  if (!manifestPath) {
    return { reason: `插件目录缺少清单文件：${rootPath}` };
  }

  try {
    return { integrity: sealDigest(record, readFileSync(manifestPath)) };
  } catch (error) {
    return { reason: describeManifestReadFailure(manifestPath, error) };
  }
}

/** 同 `computeInstalledPluginIntegrity`，使用异步文件读取。 */
async function computeInstalledPluginIntegrityAsync(
  record: SealableRecord,
  rootPath: string,
): Promise<IntegrityComputation> {
  for (const relativePath of MANIFEST_RELATIVE_PATHS) {
    const manifestPath = join(rootPath, relativePath);
    try {
      return { integrity: sealDigest(record, await readFile(manifestPath)) };
    } catch (error) {
      // 低优先级清单可以不存在；其它读取失败（权限、目录占位等）必须带路径上报，不能当作缺失。
      if (isMissingFileError(error)) continue;
      return { reason: describeManifestReadFailure(manifestPath, error) };
    }
  }

  return { reason: `插件目录缺少清单文件：${rootPath}` };
}

/** 校验已登记的封印；缺少封印、清单读不到或摘要不符都判为不可信，并给出具体原因。 */
function verifyInstalledPluginIntegrity(
  record: VerifiableRecord,
  rootPath: string,
): IntegrityVerdict {
  const missing = missingSealVerdict(record);
  if (missing) return missing;

  return compareSeal(record, computeInstalledPluginIntegrity(record, rootPath));
}

/** 同 `verifyInstalledPluginIntegrity`，使用异步文件读取。 */
async function verifyInstalledPluginIntegrityAsync(
  record: VerifiableRecord,
  rootPath: string,
): Promise<IntegrityVerdict> {
  const missing = missingSealVerdict(record);
  if (missing) return missing;

  return compareSeal(record, await computeInstalledPluginIntegrityAsync(record, rootPath));
}

/**
 * 读取侧的统一规则：登记顶层带 `integrityVersion` 时，只保留通过封印校验的记录并返回被排除者及原因；
 * 旧版本写出的登记没有该标记，整体放行，避免升级后所有插件同时变成未安装。
 */
export function partitionInstalledRecords<T extends VerifiableRecord>(
  registry: { integrityVersion?: unknown },
  records: readonly T[],
  resolveRoot: (record: T) => string,
): TrustedPartition<T> {
  if (registry.integrityVersion !== INSTALLED_INTEGRITY_VERSION) {
    return { trusted: [...records], rejected: [] };
  }

  const trusted: T[] = [];
  const rejected: RejectedRecord<T>[] = [];
  for (const record of records) {
    const verdict = verifyInstalledPluginIntegrity(record, resolveRoot(record));
    if (verdict.trusted) {
      trusted.push(record);
    } else {
      rejected.push({ record, reason: verdict.reason });
    }
  }

  return { trusted, rejected };
}

/** 同 `partitionInstalledRecords`，使用异步文件读取。 */
export async function partitionInstalledRecordsAsync<T extends VerifiableRecord>(
  registry: { integrityVersion?: unknown },
  records: readonly T[],
  resolveRoot: (record: T) => string,
): Promise<TrustedPartition<T>> {
  if (registry.integrityVersion !== INSTALLED_INTEGRITY_VERSION) {
    return { trusted: [...records], rejected: [] };
  }

  const checked = await Promise.all(
    records.map(async (record) => ({
      record,
      verdict: await verifyInstalledPluginIntegrityAsync(record, resolveRoot(record)),
    })),
  );

  const trusted: T[] = [];
  const rejected: RejectedRecord<T>[] = [];
  for (const { record, verdict } of checked) {
    if (verdict.trusted) {
      trusted.push(record);
    } else {
      rejected.push({ record, reason: verdict.reason });
    }
  }

  return { trusted, rejected };
}

/**
 * 旧版本登记的一次性迁移：为仍缺少封印、且清单可读的记录补写封印。
 * 清单缺失的记录保持原样，登记带上版本标记后读取时会按规则被排除。
 */
export function sealLegacyRecords<T extends VerifiableRecord>(
  records: readonly T[],
  resolveRoot: (record: T) => string,
): T[] {
  return records.map((record) => {
    if (typeof record.integrity === "string" && record.integrity.length > 0) return record;

    const computed = computeInstalledPluginIntegrity(record, resolveRoot(record));
    return "integrity" in computed ? { ...record, integrity: computed.integrity } : record;
  });
}

function missingSealVerdict(record: VerifiableRecord): IntegrityVerdict | undefined {
  // 登记来自磁盘，类型声明不能保证字段确实是字符串。
  if (typeof record.integrity !== "string" || record.integrity.length === 0) {
    return { trusted: false, reason: "安装记录没有完整性封印" };
  }

  return undefined;
}

function compareSeal(record: VerifiableRecord, computed: IntegrityComputation): IntegrityVerdict {
  if ("reason" in computed) {
    return { trusted: false, reason: computed.reason };
  }

  if (computed.integrity !== record.integrity) {
    return { trusted: false, reason: "安装记录或插件清单与安装时的封印不一致" };
  }

  return { trusted: true };
}

function sealDigest(record: SealableRecord, manifestBytes: Buffer): string {
  const manifestSha256 = sha256(manifestBytes);
  return sha256(
    Buffer.from([INTEGRITY_PREFIX, record.id, record.version, manifestSha256].join("\n")),
  );
}

function findManifestPathSync(rootPath: string): string | null {
  for (const relativePath of MANIFEST_RELATIVE_PATHS) {
    const candidate = join(rootPath, relativePath);
    if (existsSync(candidate)) return candidate;
  }

  return null;
}

function describeManifestReadFailure(manifestPath: string, error: unknown): string {
  const detail = error instanceof Error ? error.message : String(error);
  return `读取插件清单失败：${manifestPath}（${detail}）`;
}

function isMissingFileError(error: unknown): boolean {
  const code = (error as NodeJS.ErrnoException | undefined)?.code;
  return code === "ENOENT" || code === "ENOTDIR";
}

function sha256(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex");
}
