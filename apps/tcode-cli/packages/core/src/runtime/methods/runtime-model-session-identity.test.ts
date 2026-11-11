import assert from "node:assert/strict";
import test from "node:test";
import {
  getCurrentModelInvocationContext,
  type Model,
  type ModelInvocationContext,
  type ModelRequest,
  type ModelSessionIdentity,
} from "@tcode/contracts";
import type { AgentRuntimeInternal } from "../internal.js";
import type { SessionRequestIdentityPort } from "../types.js";
import { createRuntimeModel } from "./runtime-model.js";

const selection = { providerId: "hub:gateway", modelId: "model-a" };

/** 记录每次调用时模型句柄所处的调用上下文。 */
function createCapturingModel(contexts: Array<ModelInvocationContext | undefined>): Model {
  const model: Model = {
    providerId: selection.providerId,
    modelId: selection.modelId,
    properties: {},
    optionSpecs: {},
    options: {},
    bind: () => model,
    async generateText() {
      contexts.push(getCurrentModelInvocationContext());
      return {} as never;
    },
    streamText() {
      contexts.push(getCurrentModelInvocationContext());
      return (async function* () {})();
    },
  } as unknown as Model;
  return model;
}

function createRuntime(
  model: Model,
  sessionRequestIdentityPort: SessionRequestIdentityPort | undefined,
): AgentRuntimeInternal {
  return {
    config: { taskType: "interactive" },
    modelFactory: () => model,
    sessionRequestIdentityPort,
  } as unknown as AgentRuntimeInternal;
}

const request = { messages: [] } as unknown as ModelRequest;

test("会话级模型句柄：每次请求前从端口读取最新的会话归属", async () => {
  const contexts: Array<ModelInvocationContext | undefined> = [];
  let identity: ModelSessionIdentity | undefined = { sessionId: "session-root" };
  const runtime = createRuntime(createCapturingModel(contexts), { resolve: () => identity });
  const model = createRuntimeModel(runtime, { selection });

  await model.generateText(request);
  // 同一个模型句柄在两次请求之间，用户的下一条命令更新了项目名。
  identity = { sessionId: "session-root", projectName: "智能文档解析" };
  await model.generateText(request);
  for await (const _event of model.streamText(request)) {
    // 只需要触发一次调用
  }

  assert.deepEqual(
    contexts.map((context) => context?.sessionIdentity),
    [
      { sessionId: "session-root" },
      { sessionId: "session-root", projectName: "智能文档解析" },
      { sessionId: "session-root", projectName: "智能文档解析" },
    ],
  );
});

test("工作区级模型句柄不带会话归属，即使运行时持有端口", async () => {
  const contexts: Array<ModelInvocationContext | undefined> = [];
  const runtime = createRuntime(createCapturingModel(contexts), {
    resolve: () => ({ sessionId: "session-root", projectName: "项目甲" }),
  });

  await createRuntimeModel(runtime, { selection, scope: "workspace" }).generateText(request);

  assert.equal(contexts[0]?.sessionIdentity, undefined);
  assert.equal("sessionIdentity" in (contexts[0] ?? {}), false);
});

test("运行时没有端口，或端口没有归属时，调用上下文不出现 sessionIdentity", async () => {
  const withoutPort: Array<ModelInvocationContext | undefined> = [];
  const withEmptyPort: Array<ModelInvocationContext | undefined> = [];

  await createRuntimeModel(createRuntime(createCapturingModel(withoutPort), undefined), {
    selection,
  }).generateText(request);
  await createRuntimeModel(
    createRuntime(createCapturingModel(withEmptyPort), { resolve: () => undefined }),
    { selection },
  ).generateText(request);

  assert.equal("sessionIdentity" in (withoutPort[0] ?? {}), false);
  assert.equal("sessionIdentity" in (withEmptyPort[0] ?? {}), false);
});
