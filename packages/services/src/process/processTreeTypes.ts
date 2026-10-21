import type { TraceId } from "@tcode/shared";

export interface ProcessTreeTerminatorLogger {
  debug?: (traceId: TraceId | undefined, ...args: unknown[]) => void;
  warn: (traceId: TraceId | undefined, ...args: unknown[]) => void;
}

export interface WindowsTaskkillRequest {
  force: boolean;
  pid: number;
  timeoutMs: number;
}

export interface WindowsTaskkillResult {
  error?: unknown;
  stderr?: string;
}

export type WindowsTaskkillRunner = (
  request: WindowsTaskkillRequest,
) => Promise<WindowsTaskkillResult>;

export interface ProcessTreeTerminatorOptions {
  traceId?: TraceId;
  log?: ProcessTreeTerminatorLogger;
  forceAfterMs?: number;
  keepForceTimerRef?: boolean;
  /** POSIX Host 在 spawn(detached=true) 时拥有的独立进程组；仅用于 cleanup 边界。 */
  ownedProcessGroupId?: number;
  /** Windows Host 发起 spawn 的时间；与退出时间共同约束 root 退出后的后代归属。 */
  ownedProcessStartedAtMs?: number;
  /** root 被观察到退出的时间；Windows 约束后代创建时间，Linux 排除同号新进程组长。 */
  ownedProcessExitedAtMs?: number;
  /** 异步查询完成时读取受管 ChildProcess 的真实 exit 事件时间。 */
  resolveOwnedProcessExitedAtMs?: () => number | undefined;
  /** Windows taskkill 依赖注入；生产默认仍使用异步 execFile，确定性时序测试可替换。 */
  windowsTaskkillRunner?: WindowsTaskkillRunner;
  /** Windows taskkill 单次命令预算；默认 2 秒，测试可缩短。 */
  windowsTaskkillTimeoutMs?: number;
  /** Windows cleanup 全链路绝对截止时间（Unix epoch ms）；覆盖快照、EOF、taskkill 与 exit 观察。 */
  windowsCleanupDeadlineAtMs?: number;
}

export interface ProcessIdentity {
  parentPid: number;
  pid: number;
  processGroupId?: number;
  startTime: string;
}

export interface ProcessTreeOwnershipResolution {
  childStillOwned: boolean;
  currentIdentities: ProcessIdentity[];
  knownIdentities: ProcessIdentity[];
  /** Linux 的已知成员不可读时只保留诊断，不能作为信号目标。 */
  identityVerification?: "unavailable";
  unavailablePids?: readonly number[];
}

export interface ProcessTreeTerminationResult {
  remainingPids: number[];
  /** 无法核验不等于退出；即使没有可列出的 PID，调用方也必须保留失败与重试。 */
  identityVerification?: "unavailable";
}

export interface ProcessTreeSnapshot {
  rootPid: number;
  descendantPids: readonly number[];
  identities: readonly ProcessIdentity[];
  /** 进程表查询失败时，空 identities 不代表进程树已经退出。 */
  identityVerification?: "verified" | "unavailable";
}

export interface ProcessTreeTerminatorWaitOptions extends ProcessTreeTerminatorOptions {
  snapshot?: ProcessTreeSnapshot;
  waitAfterForceMs?: number;
}
