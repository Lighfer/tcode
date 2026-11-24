import assert from "node:assert/strict";
import test from "node:test";
import type { TCodeAppOptions } from "@tcode/bootstrap";
import { createCliModeState } from "./tui-command-state.js";
import { createTuiSubmitPrompt } from "./tui-prompt-handler.js";

test("registerPermissionRequester keeps approvals wired after submitPrompt completes and guards stale unregister", async () => {
  let capturedOptions: TCodeAppOptions | undefined;
  const fakeApp = {
    sessionId: "sess-main",
    traceId: "trace-main",
    runtime: {
      getMode: () => "build",
      getModel: () => "demo-model",
      getPlanEnabled: () => false,
      updateConfig: () => {},
    },
    getMode: () => "build",
    getModel: () => "demo-model",
    getThoughtLevel: () => undefined,
    listModels: () => [],
    listThoughtLevels: () => [],
    close: async () => {},
    submitPrompt: async () => ({
      response: "ok",
      messages: [],
      turnId: "turn-1",
      events: [],
    }),
  };

  const handler = createTuiSubmitPrompt(
    {
      skipUserConfig: true,
      loadDotenv: () => ({ keys: [], loaded: false }),
      startProcessProviderRegistryRuntime: (async () => ({
        runtime: { registryService: {} },
        dispose: () => {},
      })) as never,
      createTCodeApp: (async (options: TCodeAppOptions) => {
        capturedOptions = options;
        return fakeApp;
      }) as never,
    },
    createCliModeState("build"),
    "0.0.21",
  );

  try {
    const firstCalls: string[] = [];
    const unregisterFirst = handler.registerPermissionRequester?.(async (request) => {
      firstCalls.push(request.sessionId);
      return { decision: "allow", reason: "first", resolvedAt: new Date() };
    });

    await handler("hello", { abortSignal: new AbortController().signal });
    assert.equal(capturedOptions?.standaloneSessionControl, true);

    // 模拟主回合结束后到达的后台会话/通知驱动审批请求
    const afterTurnResult = await capturedOptions?.permissionBroker?.requestPermission({
      toolName: "Bash",
      sessionId: "sess-bg",
      input: { command: "echo ok" },
    } as never);
    assert.equal(afterTurnResult?.decision, "allow");
    assert.deepEqual(firstCalls, ["sess-bg"]);

    // 新的 TUI 实例覆盖登记后，旧实例延迟执行的注销函数不得清空新入口
    const secondCalls: string[] = [];
    const unregisterSecond = handler.registerPermissionRequester?.(async (request) => {
      secondCalls.push(request.sessionId);
      return { decision: "allow", reason: "second", resolvedAt: new Date() };
    });
    unregisterFirst?.();

    const secondResult = await capturedOptions?.permissionBroker?.requestPermission({
      toolName: "Bash",
      sessionId: "sess-bg-2",
      input: { command: "echo second" },
    } as never);
    assert.equal(secondResult?.decision, "allow");
    assert.deepEqual(secondCalls, ["sess-bg-2"]);

    unregisterSecond?.();
    const afterUnregister = await capturedOptions?.permissionBroker?.requestPermission({
      toolName: "Bash",
      sessionId: "sess-bg-3",
      input: { command: "echo denied" },
    } as never);
    assert.equal(afterUnregister?.decision, "deny");
  } finally {
    await handler.close?.();
  }
});
