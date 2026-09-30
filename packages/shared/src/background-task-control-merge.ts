import type { TCodeBackgroundTaskControlItem } from "./background-task-controls.js";

export function mergeTCodeBackgroundTaskControlItems(
  current: readonly TCodeBackgroundTaskControlItem[],
  updates: readonly TCodeBackgroundTaskControlItem[],
): TCodeBackgroundTaskControlItem[] {
  const jobsById = new Map(current.map((job) => [job.jobId, job] as const));
  for (const job of updates) {
    jobsById.set(job.jobId, job);
  }
  return Array.from(jobsById.values());
}
