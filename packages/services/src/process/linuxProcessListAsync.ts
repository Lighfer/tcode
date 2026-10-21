import { readdir, readFile } from "node:fs/promises";
import type { ChildProcess } from "node:child_process";
import type {
  ProcessIdentity,
  ProcessTreeSnapshot,
  ProcessTreeTerminatorOptions,
} from "#src/process/processTreeTypes.js";

type LinuxProcessLookup =
  | { status: "present"; identity: ProcessIdentity }
  | { status: "exited" | "unavailable" };

interface LinuxProcessList {
  identities: ProcessIdentity[];
  unavailablePids: number[];
  available: boolean;
}

export interface LinuxIdentityVerification {
  identities: ProcessIdentity[];
  unavailablePids: number[];
}

/** 单次进程查询沿原系统命令的一秒预算；超时结果不再等待或接纳晚到的内核读取。 */
async function readWithBudget<T>(
  query: (signal: AbortSignal) => Promise<T>,
  unavailable: T,
): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<T>((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve(unavailable);
    }, 1_000);
  });
  try {
    return await Promise.race([query(controller.signal), deadline]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** 命令名可以包含括号和换行，必须先定位其末尾，再按 stat 的固定字段读取身份。 */
export function parseLinuxProcessStat(
  expectedPid: number,
  stat: string,
): { identity: ProcessIdentity; exited: boolean } | undefined {
  const commandStart = stat.indexOf("(");
  const commandEnd = stat.lastIndexOf(")");
  if (commandStart < 0 || commandEnd <= commandStart) return undefined;
  const pidText = stat.slice(0, commandStart).trim();
  const pid = Number(pidText);
  const fields = stat
    .slice(commandEnd + 1)
    .trim()
    .split(/\s+/);
  const parentPid = Number(fields[1]);
  const processGroupId = Number(fields[2]);
  const startTicks = fields[19];
  if (
    !Number.isSafeInteger(pid) ||
    !/^\d+$/.test(pidText) ||
    pid <= 0 ||
    pid !== expectedPid ||
    !Number.isSafeInteger(parentPid) ||
    !/^\d+$/.test(fields[1] ?? "") ||
    parentPid < 0 ||
    !Number.isSafeInteger(processGroupId) ||
    !/^\d+$/.test(fields[2] ?? "") ||
    processGroupId <= 0 ||
    !/^[RSDZTtXxKWPI]$/.test(fields[0] ?? "") ||
    !startTicks ||
    !/^\d+$/.test(startTicks)
  )
    return undefined;
  return {
    identity: { pid, parentPid, processGroupId, startTime: `linux-ticks:${startTicks}` },
    exited: fields[0] === "Z" || fields[0] === "X" || fields[0] === "x",
  };
}

/** 文件消失是正常退出；权限、读取或解析失败没有资格证明受管进程已经结束。 */
async function readLinuxProcessIdentity(
  pid: number,
  signal: AbortSignal,
): Promise<LinuxProcessLookup> {
  try {
    const parsed = parseLinuxProcessStat(
      pid,
      await readFile(`/proc/${pid}/stat`, { encoding: "utf8", signal }),
    );
    if (!parsed) return { status: "unavailable" };
    return parsed.exited ? { status: "exited" } : { status: "present", identity: parsed.identity };
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    return { status: code === "ENOENT" || code === "ESRCH" ? "exited" : "unavailable" };
  }
}

/** 扫描和定向复核共用同一并发上限；取消后不再向线程池提交剩余读取。 */
async function readProcessRecords(
  pids: readonly number[],
  signal: AbortSignal,
): Promise<LinuxProcessLookup[]> {
  const records: LinuxProcessLookup[] = [];
  let nextIndex = 0;
  await Promise.all(
    Array.from({ length: Math.min(pids.length, 16) }, async () => {
      while (nextIndex < pids.length) {
        const index = nextIndex++;
        records[index] = signal.aborted
          ? { status: "unavailable" }
          : await readLinuxProcessIdentity(pids[index]!, signal);
      }
    }),
  );
  return records;
}

/** 有界并发扫描 /proc，避免进程较多时一次提交大量文件读取占满线程池。 */
async function readLinuxProcessList(
  options: ProcessTreeTerminatorOptions,
): Promise<LinuxProcessList> {
  const unavailable: LinuxProcessList = { identities: [], unavailablePids: [], available: false };
  return await readWithBudget(async (signal) => {
    let pids: number[];
    try {
      pids = (await readdir("/proc", { withFileTypes: true }))
        .filter((entry) => entry.isDirectory() && /^[1-9]\d*$/.test(entry.name))
        .map((entry) => Number(entry.name))
        .filter(Number.isSafeInteger);
    } catch (error) {
      options.log?.warn(
        options.traceId,
        "无法枚举 Linux runtime 进程表，清理结果必须保留无法核验状态",
        error,
      );
      return unavailable;
    }
    if (signal.aborted) return unavailable;
    const records = await readProcessRecords(pids, signal);
    return {
      available: true,
      identities: records.flatMap((record) =>
        record.status === "present" ? [record.identity] : [],
      ),
      unavailablePids: pids.filter((_, index) => records[index]?.status === "unavailable"),
    };
  }, unavailable);
}

/** 定向复核已知身份。父进程变化允许系统接管后代，启动 tick 和进程组必须保持一致。 */
export async function verifyLinuxProcessIdentities(
  identities: readonly ProcessIdentity[],
): Promise<LinuxIdentityVerification> {
  if (identities.length === 0) return { identities: [], unavailablePids: [] };
  return await readWithBudget(
    async (signal) => {
      const records = await readProcessRecords(
        identities.map((identity) => identity.pid),
        signal,
      );
      return {
        identities: identities.filter((identity, index) => {
          const record = records[index];
          return (
            record?.status === "present" &&
            record.identity.startTime === identity.startTime &&
            record.identity.processGroupId === identity.processGroupId
          );
        }),
        unavailablePids: identities
          .filter((_, index) => records[index]?.status === "unavailable")
          .map((identity) => identity.pid),
      };
    },
    { identities: [], unavailablePids: identities.map((identity) => identity.pid) },
  );
}

function snapshot(
  rootPid: number,
  identities: ProcessIdentity[],
  unavailable: boolean,
): ProcessTreeSnapshot {
  return {
    rootPid,
    descendantPids: identities
      .filter((identity) => identity.pid !== rootPid)
      .map((identity) => identity.pid),
    identities,
    identityVerification: unavailable ? "unavailable" : "verified",
  };
}

/** 同一份 /proc 数据决定关系和启动标识，不再拼接 ps 与 /proc 的两次身份。 */
export async function captureLinuxProcessTreeSnapshot(
  child: ChildProcess,
  options: ProcessTreeTerminatorOptions,
): Promise<ProcessTreeSnapshot | undefined> {
  const rootPid = child.pid;
  if (rootPid == null) return undefined;
  const list = await readLinuxProcessList(options);
  const root = list.identities.find((identity) => identity.pid === rootPid);
  const childExited = child.exitCode !== null || child.signalCode !== null;
  if (childExited && root) {
    // 已观察到原 child 退出后出现的同号活进程不能认领；僵尸已在读取层排除。
    return snapshot(rootPid, [], true);
  }
  const included = new Set<number>();
  const identities: ProcessIdentity[] = [];
  // 扫描期间 root 可能退出；spawn 时持有的独立进程组仍可保留被系统接管的原组成员。
  const ownedGroup = options.ownedProcessGroupId === rootPid || root?.processGroupId === rootPid;
  const childrenByParent = new Map<number, ProcessIdentity[]>();
  for (const identity of list.identities) {
    const children = childrenByParent.get(identity.parentPid) ?? [];
    children.push(identity);
    childrenByParent.set(identity.parentPid, children);
    if (identity.pid === rootPid || (ownedGroup && identity.processGroupId === rootPid)) {
      identities.push(identity);
      included.add(identity.pid);
    }
  }
  // 只从已核验的 root 或原进程组成员扩展后代，不能把裸 root PID 当作关系起点。
  const pending = [...included];
  for (let index = 0; index < pending.length; index++) {
    for (const identity of childrenByParent.get(pending[index]!) ?? []) {
      if (!included.has(identity.pid)) {
        included.add(identity.pid);
        identities.push(identity);
        pending.push(identity.pid);
      }
    }
  }
  return snapshot(rootPid, identities, !list.available || list.unavailablePids.includes(rootPid));
}

/** 只在 transport 已持有 spawn 的独立 PGID 时调用，不沿普通宿主进程组认领成员。 */
export async function captureLinuxProcessGroupSnapshot(
  processGroupId: number,
  options: ProcessTreeTerminatorOptions,
): Promise<ProcessTreeSnapshot | undefined> {
  if (!Number.isSafeInteger(processGroupId) || processGroupId <= 0) return undefined;
  const list = await readLinuxProcessList(options);
  if (
    options.ownedProcessExitedAtMs !== undefined &&
    list.identities.some((identity) => identity.pid === processGroupId)
  ) {
    // 原组长已经退出，当前同号组长不能再凭历史 PGID 获得回收权限。
    return snapshot(processGroupId, [], true);
  }
  return snapshot(
    processGroupId,
    list.identities.filter((identity) => identity.processGroupId === processGroupId),
    !list.available || list.unavailablePids.includes(processGroupId),
  );
}
