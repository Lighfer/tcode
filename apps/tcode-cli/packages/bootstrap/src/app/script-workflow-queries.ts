import type { ScriptWorkflowStorePort } from "@tcode/contracts";
import { formatScriptWorkflowList, formatScriptWorkflowRun } from "./script-workflow-format.js";
import type { ScriptWorkflowRuntimeDeps } from "./script-workflow-runtime.js";

/** 从既有journal读取脚本运行列表，不创建第二份运行状态。 */
export async function listScriptWorkflowRuns(
  store: ScriptWorkflowStorePort,
  deps: ScriptWorkflowRuntimeDeps,
  input: { limit?: number },
) {
  const runs = await store.listScriptWorkflowRuns({
    cwd: deps.workingDirectory,
    limit: input.limit ?? 20,
  });
  return {
    response: formatScriptWorkflowList(runs),
    traceId: deps.traceContext.traceId,
  };
}

/** 从既有journal读取运行及活动状态。 */
export async function readScriptWorkflowStatus(
  store: ScriptWorkflowStorePort,
  deps: ScriptWorkflowRuntimeDeps,
  input: { runId?: string },
) {
  const run = input.runId
    ? await store.getScriptWorkflowRun(input.runId)
    : (
        await store.listScriptWorkflowRuns({
          cwd: deps.workingDirectory,
          limit: 1,
        })
      )[0];
  if (!run) {
    return {
      response: "No workflow run found.",
      traceId: deps.traceContext.traceId,
    };
  }
  const activities = await store.listScriptWorkflowActivities({ runId: run.id });
  return {
    response: formatScriptWorkflowRun({ activities, run }),
    runId: run.id,
    status: run.status,
    traceId: deps.traceContext.traceId,
  };
}
