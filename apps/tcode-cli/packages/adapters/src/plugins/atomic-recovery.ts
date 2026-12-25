import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, renameSync, rmSync } from "node:fs";
import { access, readFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";

interface AtomicTransactionRecordV1 {
  stageName: string;
  version: 1;
}

export interface AtomicTransactionRecordV2 {
  authorityPath?: string;
  hadTarget: boolean;
  mode: "coordinated" | "standalone";
  ownerId: string;
  ownerPid: number;
  stageName: string;
  transactionId: string;
  version: 2;
}

type AtomicTransactionRecord = AtomicTransactionRecordV1 | AtomicTransactionRecordV2;

export const atomicProcessOwnerId = randomUUID();
export const activeAtomicTargets = new Map<
  string,
  Pick<AtomicTransactionRecordV2, "authorityPath" | "hadTarget" | "mode" | "transactionId">
>();

export function getAtomicRecoveryPaths(targetPath: string): {
  backupPath: string;
  transactionPath: string;
} {
  const parent = dirname(targetPath);
  const name = basename(targetPath);
  return {
    backupPath: join(parent, `.${name}.backup`),
    transactionPath: join(parent, `.${name}.transaction.json`),
  };
}

/** 读取 standalone 原子文件的完整一代；恢复清理由现有写入口负责，读者不抢占事务。 */
export async function readStandaloneAtomicFile(targetPath: string): Promise<string> {
  const { backupPath, transactionPath } = getAtomicRecoveryPaths(targetPath);
  let preferBackup = false;
  try {
    const transaction = JSON.parse(
      await readFile(transactionPath, "utf8"),
    ) as Partial<AtomicTransactionRecordV2>;
    preferBackup =
      transaction.version === 2 &&
      transaction.mode === "standalone" &&
      typeof transaction.ownerId === "string" &&
      Number.isSafeInteger(transaction.ownerPid) &&
      (transaction.ownerPid ?? 0) > 0 &&
      isAtomicTransactionOwnerAlive(transaction as AtomicTransactionRecordV2);
  } catch {
    // 没有事务标记时优先读取 target；崩溃留下的 backup 仍可作为缺失回退。
  }
  const first = preferBackup ? backupPath : targetPath;
  const second = preferBackup ? targetPath : backupPath;
  try {
    return await readFile(first, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    // writer 可以在选定路径之后完成 promote/finalize；只在缺失时读取另一完整文件。
    return await readFile(second, "utf8");
  }
}

export function recoverAtomicTargetSync(targetPath: string): string {
  const parent = dirname(targetPath);
  const name = basename(targetPath);
  const { backupPath, transactionPath } = getAtomicRecoveryPaths(targetPath);
  const targetKey = resolve(targetPath);
  const activeTransaction = activeAtomicTargets.get(targetKey);

  let transaction: AtomicTransactionRecord | undefined;
  try {
    transaction = parseAtomicTransaction(JSON.parse(readFileSync(transactionPath, "utf8")));
  } catch {
    transaction = undefined;
  }

  // marker 只表示事务已经开始，不能证明 writer 已退出。普通 overview/discovery
  // 读取若恢复仍活跃的事务，会抢走 rollback backup，甚至删除 writer 的 staging。
  // 读取活跃事务时返回“已提交的一代”：权威状态未带 transactionId 时读 backup，带 id 后读 target。
  if (activeTransaction) {
    return resolveLiveAtomicReadPath(targetPath, backupPath, activeTransaction);
  }
  if (transaction?.version === 2 && isAtomicTransactionOwnerAlive(transaction)) {
    return resolveLiveAtomicReadPath(targetPath, backupPath, transaction);
  }

  if (transaction?.version === 2 && transaction.mode === "coordinated") {
    const authorityCommitted =
      typeof transaction.authorityPath === "string" &&
      authorityContainsTransactionSync(transaction.authorityPath, transaction.transactionId);
    if (authorityCommitted) {
      if (existsSync(targetPath) && existsSync(backupPath)) {
        rmSync(backupPath, { force: true, recursive: true });
      } else if (!existsSync(targetPath) && existsSync(backupPath)) {
        // 理论上权威状态只会在 target 激活后写入；异常磁盘状态下优先恢复一个完整版本。
        renameSync(backupPath, targetPath);
      }
    } else if (existsSync(backupPath)) {
      rmSync(targetPath, { force: true, recursive: true });
      renameSync(backupPath, targetPath);
    } else if (!transaction.hadTarget) {
      rmSync(targetPath, { force: true, recursive: true });
    }
  } else if (!existsSync(targetPath) && existsSync(backupPath)) {
    renameSync(backupPath, targetPath);
  } else if (existsSync(targetPath) && existsSync(backupPath)) {
    rmSync(backupPath, { force: true, recursive: true });
  }

  if (transaction?.stageName.startsWith(`.${name}.stage-`)) {
    rmSync(join(parent, transaction.stageName), { force: true, recursive: true });
  }
  rmSync(transactionPath, { force: true });
  return targetPath;
}

function resolveLiveAtomicReadPath(
  targetPath: string,
  backupPath: string,
  transaction: Pick<
    AtomicTransactionRecordV2,
    "authorityPath" | "hadTarget" | "mode" | "transactionId"
  >,
): string {
  if (
    transaction.mode === "coordinated" &&
    transaction.authorityPath &&
    authorityContainsTransactionSync(transaction.authorityPath, transaction.transactionId)
  ) {
    return targetPath;
  }
  if (existsSync(backupPath)) return backupPath;
  if (transaction.hadTarget && existsSync(targetPath)) return targetPath;
  return backupPath;
}

function isAtomicTransactionOwnerAlive(transaction: AtomicTransactionRecordV2): boolean {
  if (transaction.ownerPid === process.pid) {
    return transaction.ownerId === atomicProcessOwnerId;
  }
  try {
    process.kill(transaction.ownerPid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

function authorityContainsTransactionSync(authorityPath: string, transactionId: string): boolean {
  const readableAuthorityPath = recoverAtomicTargetSync(authorityPath);
  let value: unknown;
  try {
    value = JSON.parse(readFileSync(readableAuthorityPath, "utf8")) as unknown;
  } catch {
    return false;
  }
  return containsTransaction(value, transactionId);
}

function containsTransaction(value: unknown, transactionId: string): boolean {
  const pending: unknown[] = [value];
  while (pending.length > 0) {
    const current = pending.pop();
    if (!current || typeof current !== "object") continue;
    if (!Array.isArray(current) && "cacheTransactionId" in current) {
      const record = current as { cacheTransactionId?: unknown };
      if (record.cacheTransactionId === transactionId) return true;
    }
    pending.push(...(Array.isArray(current) ? current : Object.values(current)));
  }
  return false;
}

export async function pathExists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

function parseAtomicTransaction(value: unknown): AtomicTransactionRecord | undefined {
  const parsed = value as Partial<AtomicTransactionRecord>;
  if (typeof parsed !== "object" || parsed === null) return undefined;
  if (parsed.version === 1 && typeof parsed.stageName === "string") {
    return { stageName: parsed.stageName, version: 1 };
  } else if (
    parsed.version === 2 &&
    typeof parsed.stageName === "string" &&
    typeof parsed.transactionId === "string" &&
    typeof parsed.ownerId === "string" &&
    Number.isSafeInteger(parsed.ownerPid) &&
    (parsed.ownerPid ?? 0) > 0 &&
    typeof parsed.hadTarget === "boolean" &&
    (parsed.mode === "coordinated" || parsed.mode === "standalone") &&
    (parsed.authorityPath === undefined || typeof parsed.authorityPath === "string")
  ) {
    return parsed as AtomicTransactionRecordV2;
  }
  return undefined;
}

/**
 * 发现读取完整版本；不接管仍活跃的安装事务。
 * 已死亡事务的残留在返回前恢复成 target：discovery 的路径会被会话长期持有，
 * 若直接返回 backup，后续 describe/安装触发的恢复会把它改名为 target，会话里的 Skill/Hook 路径随即 ENOENT。
 */
export async function resolveAtomicReadPath(targetPath: string): Promise<string> {
  const { backupPath, transactionPath } = getAtomicRecoveryPaths(targetPath);
  let transaction: AtomicTransactionRecord | undefined;
  try {
    transaction = parseAtomicTransaction(JSON.parse(await readFile(transactionPath, "utf8")));
  } catch {
    transaction = undefined;
  }
  const live =
    activeAtomicTargets.get(resolve(targetPath)) ??
    (transaction?.version === 2 && isAtomicTransactionOwnerAlive(transaction)
      ? transaction
      : undefined);
  if (live) {
    let committed = false;
    if (live.mode === "coordinated" && live.authorityPath) {
      try {
        committed = containsTransaction(
          JSON.parse(await readStandaloneAtomicFile(live.authorityPath)),
          live.transactionId,
        );
      } catch {
        committed = false;
      }
    }
    if (committed) return targetPath;
    if (await pathExists(backupPath)) return backupPath;
    return live.hadTarget && (await pathExists(targetPath)) ? targetPath : backupPath;
  }
  // 常态无残留，不进入恢复；只有崩溃残留才走与 describe/activation 相同的同步恢复。
  if (!transaction && !(await pathExists(backupPath))) return targetPath;
  // 恢复内部会再检查一次活跃事务：异步检查之后才启动的 writer 不会被抢走 backup。
  return recoverAtomicTargetSync(targetPath);
}

type AtomicGeneration = Pick<
  AtomicTransactionRecordV2,
  "authorityPath" | "hadTarget" | "mode" | "transactionId"
>;

/** 两个读取入口各自收集的磁盘事实。 */
interface AtomicTargetFacts {
  /** 本进程登记的活跃事务，否则为磁盘上的 v2 事务记录。 */
  generation?: AtomicGeneration;
  /** 事务仍由本进程或另一个存活进程持有。 */
  live: boolean;
  /** coordinated 事务的 transactionId 已写入权威状态。 */
  committed: boolean;
  targetExists: boolean;
  backupExists: boolean;
}

interface AtomicTargetDecision {
  /** 已提交的一代当前所在位置。 */
  read: "target" | "backup";
  /** 读的是 target，且没有仍在进行的未提交事务；只有 stable 的 target 可作为执行根。 */
  stable: boolean;
  /** 事务无人持有时的修复动作，只由同步恢复入口执行。 */
  repair: "none" | "restore_backup" | "drop_backup" | "drop_target";
}

/** 同步恢复与异步只读入口共用的原子事务状态判定。 */
function decideAtomicState(facts: AtomicTargetFacts): AtomicTargetDecision {
  const { generation, live, committed, targetExists, backupExists } = facts;
  const repair = (action: AtomicTargetDecision["repair"]) => (live ? "none" : action);
  if (committed) {
    if (targetExists || !backupExists)
      return {
        read: "target",
        stable: true,
        repair: repair(backupExists ? "drop_backup" : "none"),
      };
    return { read: "backup", stable: false, repair: repair("restore_backup") };
  }
  if (live || generation?.mode === "coordinated") {
    if (backupExists) return { read: "backup", stable: false, repair: repair("restore_backup") };
    if (generation?.hadTarget || !targetExists)
      return { read: "target", stable: !live, repair: "none" };
    return { read: "backup", stable: false, repair: repair("drop_target") };
  }
  if (targetExists || !backupExists)
    return { read: "target", stable: true, repair: backupExists ? "drop_backup" : "none" };
  return { read: "backup", stable: false, repair: "restore_backup" };
}

/** 异步 discovery 只选择已提交的一代；事务清理仍归安装/恢复所有者。 */
export async function readAtomicTarget(targetPath: string): Promise<{
  path: string;
  stable: boolean;
  files: string[];
}> {
  const { backupPath, transactionPath } = getAtomicRecoveryPaths(targetPath);
  const files = [transactionPath];
  const transaction = await readFile(transactionPath, "utf8")
    .then((text) => parseAtomicTransaction(JSON.parse(text)))
    .catch(() => undefined);
  const active = activeAtomicTargets.get(resolve(targetPath));
  const generation = active ?? (transaction?.version === 2 ? transaction : undefined);
  let committed = false;
  if (generation?.mode === "coordinated" && generation.authorityPath) {
    const authority = await readAtomicTarget(generation.authorityPath);
    files.push(generation.authorityPath, ...authority.files);
    committed = await readFile(authority.path, "utf8")
      .then((text) => containsTransaction(JSON.parse(text), generation.transactionId))
      .catch(() => false);
  }
  const decision = decideAtomicState({
    generation,
    live:
      Boolean(active) || (transaction?.version === 2 && isAtomicTransactionOwnerAlive(transaction)),
    committed,
    targetExists: await pathExists(targetPath),
    backupExists: await pathExists(backupPath),
  });
  // backup 仅是提交前的读取视图，不能成为 cwd、环境变量或命令中的执行根。
  return {
    path: decision.read === "backup" ? backupPath : targetPath,
    stable: decision.stable,
    files,
  };
}
