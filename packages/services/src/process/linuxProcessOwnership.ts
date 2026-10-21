import type { ChildProcess } from "node:child_process";
import {
  captureLinuxProcessTreeSnapshot,
  verifyLinuxProcessIdentities,
} from "#src/process/linuxProcessListAsync.js";
import type {
  ProcessIdentity,
  ProcessTreeOwnershipResolution,
  ProcessTreeTerminatorOptions,
} from "#src/process/processTreeTypes.js";

/** Linux 的异步查询只能扩展仍通过启动标识校验的 root；延迟 force 不重新认领裸 PID。 */
export async function resolveLinuxProcessOwnership(
  child: ChildProcess,
  knownIdentities: readonly ProcessIdentity[],
  options: ProcessTreeTerminatorOptions,
  allowRootDiscovery: boolean,
): Promise<ProcessTreeOwnershipResolution> {
  const current = await verifyLinuxProcessIdentities(knownIdentities);
  const rootStillCurrent = current.identities.some((identity) => identity.pid === child.pid);
  const mayDiscover = rootStillCurrent || (knownIdentities.length === 0 && allowRootDiscovery);
  const fresh =
    mayDiscover && child.exitCode === null && child.signalCode === null
      ? await captureLinuxProcessTreeSnapshot(child, options)
      : undefined;
  const freshRoot = fresh?.identities.find((identity) => identity.pid === child.pid);
  const knownRoot = knownIdentities.find((identity) => identity.pid === child.pid);
  const mayMerge =
    freshRoot &&
    (!knownRoot ||
      (freshRoot.startTime === knownRoot.startTime &&
        freshRoot.processGroupId === knownRoot.processGroupId));
  const merged = [
    ...new Map(
      [...knownIdentities, ...(mayMerge ? fresh!.identities : [])].map((identity) => [
        identity.pid,
        identity,
      ]),
    ).values(),
  ];
  // 枚举结束后再次定向核对，不能把查询期间退出或已复用的 root 当作发信号依据。
  const verified = mayMerge ? await verifyLinuxProcessIdentities(merged) : current;
  const unavailablePids = [...new Set([...current.unavailablePids, ...verified.unavailablePids])];
  return {
    childStillOwned: verified.identities.some((identity) => identity.pid === child.pid),
    currentIdentities: verified.identities,
    knownIdentities: merged,
    ...(unavailablePids.length > 0 || fresh?.identityVerification === "unavailable"
      ? { identityVerification: "unavailable" as const, unavailablePids }
      : {}),
  };
}
