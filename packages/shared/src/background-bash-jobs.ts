import {
  collectVisibleTCodeBackgroundTaskControlItems,
  getTCodeBackgroundTaskControlItemElapsedMs,
  isActiveTCodeBackgroundTaskControlItem,
  parseTCodeBackgroundTaskControlItems,
  type TCodeBackgroundTaskControlItem,
  type TCodeBackgroundTaskControlStatus,
} from "./background-task-controls.js";

export type TCodeBackgroundBashJobStatus = TCodeBackgroundTaskControlStatus;
export type TCodeBackgroundBashJob = TCodeBackgroundTaskControlItem & {
  taskKind: "bash";
};

export function parseTCodeBackgroundBashJobs(value: unknown): TCodeBackgroundBashJob[] {
  return parseTCodeBackgroundTaskControlItems(value).filter(isBackgroundBashJob);
}

export function isActiveTCodeBackgroundBashJob(job: TCodeBackgroundBashJob): boolean {
  return isActiveTCodeBackgroundTaskControlItem(job);
}

export function getTCodeBackgroundBashJobElapsedMs(
  job: TCodeBackgroundBashJob,
  now = Date.now(),
): number {
  return getTCodeBackgroundTaskControlItemElapsedMs(job, now);
}

export function collectVisibleTCodeBackgroundBashJobs(
  jobs: readonly TCodeBackgroundBashJob[],
  now = Date.now(),
  thresholdMs = 30_000,
): Array<TCodeBackgroundBashJob & { elapsedMs: number }> {
  return collectVisibleTCodeBackgroundTaskControlItems(jobs, now, thresholdMs) as Array<
    TCodeBackgroundBashJob & { elapsedMs: number }
  >;
}

function isBackgroundBashJob(job: TCodeBackgroundTaskControlItem): job is TCodeBackgroundBashJob {
  return job.taskKind === "bash";
}
