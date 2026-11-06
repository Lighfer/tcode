import type {
  SessionStorePort,
  TraceContext,
  WorkflowTaskSnapshot,
  ScriptWorkflowRunStatus,
  WorkflowTaskStatus,
} from "@tcode/contracts";
import { isScriptWorkflowStore } from "./script-workflow-utils.js";

/** 从同一脚本journal投影后台任务，缺能力时返回undefined，不创建第二份任务事实。 */
export async function getWorkflowTaskSnapshot(
  deps: { sessionStore: SessionStorePort; traceContext: TraceContext },
  taskId: string,
): Promise<WorkflowTaskSnapshot | undefined> {
  if (!isScriptWorkflowStore(deps.sessionStore)) return undefined;
  const run = await deps.sessionStore.getScriptWorkflowRun(taskId);
  if (!run) return undefined;
  const status = workflowTaskStatus(run.status);
  return {
    completedAt: run.completedAt ? new Date(run.completedAt) : undefined,
    description: run.name,
    error: failureMessage(run.failure),
    name: run.name,
    output:
      status === "completed" || status === "failed" || status === "cancelled"
        ? {
            backgroundTaskId: run.id,
            name: run.name,
            response: `Workflow ${status}: ${run.id}`,
            runId: run.id,
            scriptPath: run.scriptPath,
            status: status === "completed" ? "completed" : "failed",
            traceId: deps.traceContext.traceId,
          }
        : undefined,
    runId: run.id,
    startedAt: new Date(run.startedAt ?? run.createdAt),
    status,
    taskId: run.id,
  };
}

/** 将journal状态映射为已有后台任务状态，不改变已持久化状态。 */
export function workflowTaskStatus(status: ScriptWorkflowRunStatus): WorkflowTaskStatus {
  if (status === "completed") return "completed";
  if (status === "failed") return "failed";
  if (status === "cancelled") return "cancelled";
  if (status === "pending" || status === "running" || status === "paused") return "running";
  return "lost";
}

function failureMessage(failure: unknown): string | undefined {
  if (!failure) return undefined;
  if (typeof failure === "string") return failure;
  if (typeof failure === "object" && "message" in failure) {
    const message = (failure as { message?: unknown }).message;
    return typeof message === "string" ? message : undefined;
  }
  return String(failure);
}
