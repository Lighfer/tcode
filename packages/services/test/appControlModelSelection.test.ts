import assert from "node:assert/strict";
import test from "node:test";
import { SessionControlError } from "@tcode/session-control/contracts";
import { createAppControlService } from "../src/app-control/index.js";
import { resolveAppModelSelection } from "../src/app-control/executionHelpers.js";
import type { AppControlServiceDependencies } from "../src/app-control/contract.js";
import type { ProjectTask } from "../src/project/contract.js";

type ModelView = Awaited<ReturnType<AppControlServiceDependencies["models"]["getView"]>>;

function model(modelId: string, values: string[]) {
  return {
    modelId,
    config: {
      optionSpecs: { reasoningLevel: { values } },
    },
  };
}

function provider(
  providerId: string,
  models: ReturnType<typeof model>[],
  visibility: "visible" | "hidden" = "visible",
) {
  return {
    providerId,
    providerName: providerId,
    templateId: "template",
    config: { visibility },
    models,
  };
}

function createView(): ModelView {
  return {
    revision: 1,
    preferredSelection: {
      providerId: "p1",
      modelId: "GLM-5.4",
      options: { reasoningLevel: "high" },
    },
    providers: [
      provider("p1", [
        model("GLM-5.4", ["low", "medium", "high"]),
        model("org/model", ["low", "high"]),
        model("foo$bar", ["low", "high"]),
        model("dollar", ["high"]),
        model("dollar$high", ["high"]),
        model("nolevel", []),
        model("mixed", ["high", "HIGH"]),
        model("shared", ["low", "high"]),
      ]),
      provider("p2", [model("shared", ["low", "high"])]),
      provider("p3", [model("secret", ["low", "high"])], "hidden"),
      provider("p$1", [model("m", ["low", "high"]), model("unique$bar", ["low", "high"])]),
    ],
  } as unknown as ModelView;
}

const models = {
  getView: async () => createView(),
} as AppControlServiceDependencies["models"];

async function expectInvalidSelection(input: string, pattern: RegExp) {
  await assert.rejects(
    resolveAppModelSelection(models, input),
    (error: unknown) =>
      error instanceof SessionControlError &&
      error.code === "invalid_input" &&
      pattern.test(error.message),
  );
}

test("解析 modelId、providerId/modelId 与唯一思考档位后缀", async () => {
  assert.deepEqual(await resolveAppModelSelection(models, "GLM-5.4"), {
    providerId: "p1",
    modelId: "GLM-5.4",
    options: { reasoningLevel: "high" },
  });
  assert.deepEqual(await resolveAppModelSelection(models, "p1/GLM-5.4$medium"), {
    providerId: "p1",
    modelId: "GLM-5.4",
    options: { reasoningLevel: "medium" },
  });
  assert.deepEqual(await resolveAppModelSelection(models, "GLM-5.4$HIGH"), {
    providerId: "p1",
    modelId: "GLM-5.4",
    options: { reasoningLevel: "high" },
  });
  assert.deepEqual(await resolveAppModelSelection(models, "p2/shared$HIGH"), {
    providerId: "p2",
    modelId: "shared",
    options: { reasoningLevel: "high" },
  });
});

test("支持模型名包含 / 或 $，并保持旧完整 ID 精确匹配兼容", async () => {
  assert.deepEqual(await resolveAppModelSelection(models, "org/model$low"), {
    providerId: "p1",
    modelId: "org/model",
    options: { reasoningLevel: "low" },
  });
  assert.deepEqual(await resolveAppModelSelection(models, "p1/org/model$high"), {
    providerId: "p1",
    modelId: "org/model",
    options: { reasoningLevel: "high" },
  });
  assert.deepEqual(await resolveAppModelSelection(models, "p1/foo$bar"), {
    providerId: "p1",
    modelId: "foo$bar",
    options: { reasoningLevel: "high" },
  });
  assert.deepEqual(await resolveAppModelSelection(models, "foo$bar"), {
    providerId: "p1",
    modelId: "foo$bar",
    options: { reasoningLevel: "high" },
  });
});

test("Provider 字面标识含 $ 时仍解析合法档位与无歧义完整模型", async () => {
  assert.deepEqual(await resolveAppModelSelection(models, "p$1/m$high"), {
    providerId: "p$1",
    modelId: "m",
    options: { reasoningLevel: "high" },
  });
  assert.deepEqual(await resolveAppModelSelection(models, "p$1/m$low"), {
    providerId: "p$1",
    modelId: "m",
    options: { reasoningLevel: "low" },
  });
  assert.deepEqual(await resolveAppModelSelection(models, "p$1/m"), {
    providerId: "p$1",
    modelId: "m",
    options: { reasoningLevel: "high" },
  });
  assert.deepEqual(await resolveAppModelSelection(models, "p$1/unique$bar"), {
    providerId: "p$1",
    modelId: "unique$bar",
    options: { reasoningLevel: "high" },
  });
  await expectInvalidSelection("p$1/m$ultra", /not a reasoning level.*low, high/u);
});

test("非法档位列出合法档位，无档位模型要求去掉后缀", async () => {
  await expectInvalidSelection("p1/GLM-5.4$ultra", /not a reasoning level.*low, medium, high/u);
  await expectInvalidSelection("nolevel$high", /has no reasoning levels.*Omit/u);
  await expectInvalidSelection("p1/mixed$HiGh", /matches more than one level.*high, HIGH/u);
  assert.deepEqual(await resolveAppModelSelection(models, "p1/mixed$HIGH"), {
    providerId: "p1",
    modelId: "mixed",
    options: { reasoningLevel: "HIGH" },
  });
});

test("拒绝开头、结尾与重复 $ 的非法档位语法", async () => {
  await expectInvalidSelection("$high", /cannot start with/u);
  await expectInvalidSelection("p1/$high", /cannot start with/u);
  await expectInvalidSelection("GLM-5.4$", /cannot end with/u);
  await expectInvalidSelection("GLM-5.4$high$low", /more than one/u);
});

test("拒绝歧义模型与隐藏 Provider 的选择", async () => {
  await expectInvalidSelection("shared$high", /matches more than one provider/u);
  await expectInvalidSelection("shared", /missing or ambiguous/u);
  await expectInvalidSelection("dollar$high", /matches both the model/u);

  for (const input of ["secret$low", "p3/secret$low", "p3/secret"]) {
    await assert.rejects(
      resolveAppModelSelection(models, input),
      (error: unknown) =>
        error instanceof SessionControlError &&
        error.code === "unavailable" &&
        /complete executable model selection/u.test(error.message),
    );
  }
});

test("createSession 与 sendToSession 使用同一解析结果派发命令", async () => {
  const commands: Array<{ type: string; payload: Record<string, unknown> }> = [];
  const targetTask = {
    taskId: "session_target",
    projectId: "proj-1",
    hostId: "local",
    workspacePath: "/repo/a",
    workspaceIdentity: "id-a",
    title: "Target",
    status: "completed",
    archived: false,
    pinned: false,
    updatedAt: 1,
  } as unknown as ProjectTask;
  const project = {
    id: "proj-1",
    hostId: "local",
    deleted: false,
    name: "P1",
    roots: [],
  };
  const deps: AppControlServiceDependencies = {
    sourceServerId: "local",
    projects: {
      async readTree() {
        return { projects: [project], tasks: [targetTask] } as never;
      },
      async readProjects() {
        return [project] as never;
      },
    } as never,
    tasks: {
      async getTaskMeta() {
        return undefined;
      },
      async listTaskList() {
        return [];
      },
      async renameTask() {},
      async setTaskPinned() {},
      async archiveTask() {},
      async unarchiveTask() {},
    } as never,
    agent: {
      async sendConversationCommandV4(params) {
        const envelope = params.envelope as unknown as {
          type: string;
          payload: Record<string, unknown>;
          commandId: string;
        };
        commands.push({ type: envelope.type, payload: envelope.payload });
        if (envelope.type === "createSession") {
          return {
            commandId: envelope.commandId,
            status: "accepted",
            revisionAtDecision: 0,
            result: {
              type: "createSession",
              sessionId: "session_created",
              input: { delivery: "startNow", inputId: "input-create" },
            },
          } as never;
        }
        return {
          commandId: envelope.commandId,
          status: "accepted",
          revisionAtDecision: 0,
          result: { type: "inputAccepted", delivery: "queue", inputId: "input-send" },
        } as never;
      },
    } as never,
    models,
    prepareCreation: async () => ({
      workspacePath: "/repo/a",
      workspaceIdentity: "id-a",
      additionalDirectories: [],
      projectId: "proj-1",
    }),
  };
  const service = createAppControlService(deps);
  const controller = new AbortController();
  const context = await service.bindClient({
    kind: "client",
    clientId: "client-1",
    connectionId: "conn-1",
    sourceServerId: "local",
    inputSource: { kind: "session", sessionId: "caller-session" },
    signal: controller.signal,
    assertCurrent: () => undefined,
  });
  const modelInput = "p1/GLM-5.4$medium";
  const expectedSelection = await resolveAppModelSelection(models, modelInput);

  const created = await service.control.createSession(context, {
    requestId: "req-create",
    project: { kind: "app", projectId: "proj-1", sourceServerId: "local" },
    prompt: "hello",
    model: modelInput,
  });
  assert.equal(created.creation, "created");

  await service.control.sendToSession(context, {
    requestId: "req-send",
    session: {
      kind: "app",
      sourceServerId: "local",
      workspacePath: "/repo/a",
      workspaceIdentity: "id-a",
      sessionId: "session_target",
      project: { kind: "app", projectId: "proj-1", sourceServerId: "local" },
    },
    prompt: "follow up",
    model: modelInput,
  });

  assert.deepEqual(
    commands.map((entry) => entry.type),
    ["createSession", "sendText"],
  );
  const createdConfig = commands[0]!.payload.config as { modelSelection: unknown };
  const createdFirstInput = commands[0]!.payload.firstInput as { modelSelection: unknown };
  assert.deepEqual(createdConfig.modelSelection, expectedSelection);
  assert.deepEqual(createdFirstInput.modelSelection, expectedSelection);
  assert.deepEqual(commands[1]!.payload.modelSelection, expectedSelection);
});
