import type {
  EmbeddedBrowserSitePermissionRecord,
  EmbeddedBrowserSitePermissionStore,
} from "./embeddedBrowserPermissionPolicy.js";

/**
 * 内置浏览器站点同意记录的模块级管理器：
 * - permission check/request handler 需要同步读取（Electron check handler 无异步版），
 *   因此记录常驻内存，持久化（store）在写路径异步落盘；
 * - 设置页「网站权限」与「清除浏览器数据」经同一模块读写，保证与决策口径一致。
 * Main 内的唯一写入队列先持久化候选快照，再提交内存，避免异步写入互相覆盖。
 */
let record: EmbeddedBrowserSitePermissionRecord = {};
let store: EmbeddedBrowserSitePermissionStore | null = null;
let logger: { warn: (...args: unknown[]) => void } | null = null;
let writeQueue: Promise<void> = Promise.resolve();
const runPermissions = new Map<string, Set<string>>();
const originRevisions = new Map<string, number>();
const permissionRevisions = new Map<string, number>();
let revision = 0;
let clearRevision = 0;
let generation = 0;

const permissionKey = (origin: string, permission: string): string =>
  JSON.stringify([origin, permission]);

/** 请求打开时保存代次；设置页重置后，旧弹窗的结果不能重新授予权限。 */
export function getEmbeddedBrowserPermissionRevision(origin: string, permission: string): string {
  return `${clearRevision}:${originRevisions.get(origin) ?? 0}:${permissionRevisions.get(permissionKey(origin, permission)) ?? 0}`;
}

export function hasEmbeddedBrowserRunPermission(origin: string, permission: string): boolean {
  return (
    record[origin]?.[permission] !== "deny" && runPermissions.get(origin)?.has(permission) === true
  );
}

export async function grantEmbeddedBrowserRunPermission(
  origin: string,
  permission: string,
  expectedRevision: string,
): Promise<boolean> {
  const operation = writeQueue.then(() => {
    if (
      getEmbeddedBrowserPermissionRevision(origin, permission) !== expectedRevision ||
      record[origin]?.[permission] === "deny"
    )
      return false;
    const permissions = runPermissions.get(origin) ?? new Set<string>();
    permissions.add(permission);
    runPermissions.set(origin, permissions);
    return true;
  });
  writeQueue = operation.then(
    () => undefined,
    () => undefined,
  );
  return operation;
}

export async function initEmbeddedBrowserSitePermissions(input: {
  store?: EmbeddedBrowserSitePermissionStore;
  logger: { warn: (...args: unknown[]) => void };
}): Promise<void> {
  await writeQueue;
  generation += 1;
  runPermissions.clear();
  originRevisions.clear();
  permissionRevisions.clear();
  clearRevision = ++revision;
  store = input.store ?? null;
  logger = input.logger;
  record = {};
  if (store) {
    try {
      record = await store.load();
    } catch {
      input.logger.warn("[embedded-browser-permission] 站点权限记录读取失败，将重新询问");
    }
  }
}

export function getEmbeddedBrowserSitePermission(
  origin: string,
  permission: string,
): "allow" | "deny" | undefined {
  return record[origin]?.[permission];
}

export function getEmbeddedBrowserSitePermissionSnapshot(): EmbeddedBrowserSitePermissionRecord {
  return structuredClone(record);
}

export async function writeEmbeddedBrowserSitePermission(
  origin: string,
  permission: string,
  state: "allow" | "deny",
  expectedRevision?: string,
): Promise<boolean> {
  return updateRecord(
    (next) => {
      next[origin] = { ...next[origin], [permission]: state };
    },
    { origin, permission },
    expectedRevision,
  );
}

/** state 传 "ask" 表示删除该条记录（回到每次询问）。 */
export async function removeEmbeddedBrowserSitePermission(
  origin: string,
  permission: string,
): Promise<void> {
  await updateRecord(
    (next) => {
      if (!next[origin]) return;
      delete next[origin]![permission];
      if (Object.keys(next[origin]!).length === 0) delete next[origin];
    },
    { origin, permission },
  );
}

export async function removeEmbeddedBrowserSitePermissionOrigin(origin: string): Promise<void> {
  await updateRecord(
    (next) => {
      delete next[origin];
    },
    { origin },
  );
}

export async function clearEmbeddedBrowserSitePermissions(): Promise<void> {
  await updateRecord((next) => {
    for (const origin of Object.keys(next)) delete next[origin];
  }, {});
}

function updateRecord(
  change: (next: EmbeddedBrowserSitePermissionRecord) => void,
  scope: { origin?: string; permission?: string },
  expectedRevision?: string,
): Promise<boolean> {
  const currentGeneration = generation;
  const operation = writeQueue.then(async () => {
    if (generation !== currentGeneration) return false;
    if (
      expectedRevision !== undefined &&
      scope.origin !== undefined &&
      scope.permission !== undefined &&
      getEmbeddedBrowserPermissionRevision(scope.origin, scope.permission) !== expectedRevision
    )
      return false;
    const next = structuredClone(record);
    change(next);
    // 永久授权的存储失败不能被当成成功，否则页面已经获准、重启却丢失决定。
    try {
      if (!store) throw new Error("网站权限存储不可用");
      await store.persist(next);
      if (generation !== currentGeneration) return false;
      record = next;
      const nextRevision = ++revision;
      if (scope.origin === undefined) {
        runPermissions.clear();
        clearRevision = nextRevision;
        originRevisions.clear();
        permissionRevisions.clear();
      } else if (scope.permission === undefined) {
        runPermissions.delete(scope.origin);
        originRevisions.set(scope.origin, nextRevision);
      } else {
        runPermissions.get(scope.origin)?.delete(scope.permission);
        permissionRevisions.set(permissionKey(scope.origin, scope.permission), nextRevision);
      }
      return true;
    } catch (error) {
      logger?.warn("[embedded-browser-permission] 网站权限保存失败，保留原记录");
      throw error;
    }
  });
  writeQueue = operation.then(
    () => undefined,
    () => undefined,
  );
  return operation;
}

/** 仅测试用：隔离模块级状态。 */
export function resetEmbeddedBrowserSitePermissionsForTest(): void {
  generation += 1;
  runPermissions.clear();
  originRevisions.clear();
  permissionRevisions.clear();
  clearRevision = ++revision;
  record = {};
  store = null;
  logger = null;
  writeQueue = Promise.resolve();
}
