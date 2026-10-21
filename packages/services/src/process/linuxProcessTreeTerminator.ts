import type { ChildProcess } from "node:child_process";
import {
  captureLinuxProcessTreeSnapshot,
  verifyLinuxProcessIdentities,
} from "#src/process/linuxProcessListAsync.js";
import { resolveCurrentOwnedIdentitiesAsync } from "#src/process/processTreeOwnership.js";
import type {
  ProcessIdentity,
  ProcessTreeTerminationResult,
  ProcessTreeTerminatorWaitOptions,
} from "#src/process/processTreeTypes.js";

/** kill(pid, 0) 只用于无法读取身份时的失败诊断，绝不据此取得发送终止信号的权限。 */
function mayStillBeAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== "ESRCH";
  }
}

function childHasExited(child: ChildProcess): boolean {
  return child.exitCode !== null || child.signalCode !== null;
}

function sendSignal(
  pid: number,
  signal: NodeJS.Signals,
  options: ProcessTreeTerminatorWaitOptions,
): boolean {
  try {
    process.kill(pid, signal);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ESRCH") {
      options.log?.warn(
        options.traceId,
        `发送 Linux runtime 终止信号失败 pid=${pid} signal=${signal}`,
        error,
      );
    }
    return false;
  }
}

/** 只有当前仍匹配的组成员可以证明组未被复用；组外 detached 后代仍逐个按已核验身份回收。 */
function signalOwnedIdentities(
  rootPid: number,
  identities: readonly ProcessIdentity[],
  signal: NodeJS.Signals,
  options: ProcessTreeTerminatorWaitOptions,
): void {
  const ownsGroup = identities.some((identity) => identity.processGroupId === rootPid);
  const groupSignaled = ownsGroup && sendSignal(-rootPid, signal, options);
  for (const identity of identities.toReversed()) {
    if (!groupSignaled || identity.processGroupId !== rootPid) {
      sendSignal(identity.pid, signal, options);
    }
  }
}

function waitForObservation(delayMs: number, keepRef: boolean): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, Math.max(delayMs, 0));
    if (!keepRef) timer.unref();
  });
}

/**
 * Linux 的清理和观察沿一个串行异步过程推进，不把文件 IO 放入同步查询或定时回调。
 * 所有身份和失败状态只属于这一轮调用；迟到的读取没有第二条写回或结算路径。
 */
export async function terminateLinuxProcessTreeAndWait(
  child: ChildProcess,
  options: ProcessTreeTerminatorWaitOptions,
): Promise<ProcessTreeTerminationResult> {
  const rootPid = child.pid;
  if (rootPid == null) return { remainingPids: [] };
  const startedAt = Date.now();
  const forceAt = startedAt + Math.max(options.forceAfterMs ?? 2_000, 0);
  const keepRef = Boolean(options.keepForceTimerRef);
  const snapshot =
    options.snapshot?.rootPid === rootPid
      ? options.snapshot
      : await captureLinuxProcessTreeSnapshot(child, options);
  let knownIdentities = [...(snapshot?.identities ?? [])];
  let verificationUnavailable = snapshot?.identityVerification === "unavailable";

  const reportUnavailable = (): ProcessTreeTerminationResult => {
    const remainingPids = new Set(
      knownIdentities
        .filter((identity) => mayStillBeAlive(identity.pid))
        .map((identity) => identity.pid),
    );
    if (!childHasExited(child) && mayStillBeAlive(rootPid)) remainingPids.add(rootPid);
    const result: ProcessTreeTerminationResult = {
      remainingPids: [...remainingPids],
      identityVerification: "unavailable",
    };
    options.log?.warn(options.traceId, "Linux runtime 进程身份无法核验，保留回收失败", result);
    return result;
  };
  // 同轮不可验证后不串行重试多个内核查询；由 transport 的下一次显式回收重新获取身份。
  if (verificationUnavailable) return reportUnavailable();

  const observe = async (): Promise<ProcessTreeTerminationResult> => {
    const verified = await verifyLinuxProcessIdentities(knownIdentities);
    if (verified.unavailablePids.length > 0) verificationUnavailable = true;
    if (verificationUnavailable) return reportUnavailable();
    const remainingPids = new Set(verified.identities.map((identity) => identity.pid));
    for (const pid of verified.unavailablePids) {
      if (mayStillBeAlive(pid)) remainingPids.add(pid);
    }
    // 空快照不能证明仍由原 ChildProcess 持有的 root 已退出；只报告失败，不重新取得所有权。
    if (
      !knownIdentities.some((identity) => identity.pid === rootPid) &&
      !childHasExited(child) &&
      mayStillBeAlive(rootPid)
    ) {
      verificationUnavailable = true;
      remainingPids.add(rootPid);
    }
    return {
      remainingPids: [...remainingPids],
      ...(verificationUnavailable ? { identityVerification: "unavailable" as const } : {}),
    };
  };

  const signalPhase = async (signal: NodeJS.Signals): Promise<void> => {
    const ownership = await resolveCurrentOwnedIdentitiesAsync(
      child,
      knownIdentities,
      options,
      false,
    );
    knownIdentities = ownership.knownIdentities;
    if (ownership.identityVerification === "unavailable") {
      verificationUnavailable = true;
      return;
    }
    signalOwnedIdentities(rootPid, ownership.currentIdentities, signal, options);
  };

  const observeUntil = async (deadline: number): Promise<ProcessTreeTerminationResult> => {
    while (true) {
      const result = await observe();
      if (
        result.remainingPids.length === 0 ||
        result.identityVerification === "unavailable" ||
        Date.now() >= deadline
      )
        return result;
      await waitForObservation(Math.min(25, deadline - Date.now()), keepRef);
    }
  };

  await signalPhase("SIGTERM");
  if (verificationUnavailable) return reportUnavailable();
  const graceful = await observeUntil(forceAt);
  if (graceful.remainingPids.length === 0 || graceful.identityVerification === "unavailable")
    return graceful;
  await signalPhase("SIGKILL");
  if (verificationUnavailable) return reportUnavailable();
  const result = await observeUntil(Date.now() + Math.max(options.waitAfterForceMs ?? 250, 0));
  if (result.remainingPids.length > 0 || result.identityVerification === "unavailable") {
    options.log?.warn(options.traceId, "Linux runtime 进程树回收未完成", result);
  }
  return result;
}
