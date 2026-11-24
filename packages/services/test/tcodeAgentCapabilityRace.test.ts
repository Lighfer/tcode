import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { ModelSelectionView } from "@tcode/provider";
import { setDataBaseDir } from "../src/paths.js";
import { TCodeAgentProcessManager } from "../src/tcode-agent/tcodeAgentProcessManager.js";
import { createTCodeAgentService } from "../src/tcode-agent/tcodeAgentService.js";
import type { WindowsRuntimeHost } from "../src/windows-runtime-host/contract.js";

function createFakeAgentScript(rpcLogPath: string): string {
  return `
import { appendFileSync } from "node:fs";
import readline from "node:readline";

const rpcLogPath = ${JSON.stringify(rpcLogPath)};
const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });

rl.on("line", (line) => {
  if (!line.trim()) return;
  const msg = JSON.parse(line);
  if (typeof msg.id === "undefined") return;
  appendFileSync(rpcLogPath, JSON.stringify({ method: msg.method, params: msg.params }) + "\\n");

  if (msg.method === "runtime/capabilities") {
    const hostCaps = msg.params?.hostCapabilities ?? {};
    process.stdout.write(JSON.stringify({
      id: msg.id,
      result: {
        pluginDiscoveryUi: true,
        sessionLifecycleWorkspace: true,
        sessionDirectorySource: Boolean(hostCaps.sessionDirectorySource),
        sessionWorkspaceRouting: Boolean(hostCaps.sessionWorkspaceRouting),
        independentPlanState: true,
        worktreeCwd: true,
        extensionInputSource: true,
        conversationQuoteComment: true,
      },
    }) + "\\n");
    return;
  }

  if (msg.method === "workspace/updateInteractionPreferences") {
    process.stdout.write(JSON.stringify({
      id: msg.id,
      result: {
        workspace: msg.params.workspace,
        askUserQuestionAutoResolutionEnabled: false,
        snoozedInteractionCount: 0,
      },
    }) + "\\n");
    return;
  }

  if (msg.method === "workspace/updateModelIoPreferences") {
    process.stdout.write(JSON.stringify({
      id: msg.id,
      result: {
        workspace: msg.params.workspace,
        fullRetentionEnabled: false,
        updatedSessionCount: 0,
      },
    }) + "\\n");
    return;
  }

  if (msg.method === "workspace/updateDynamicWorkflowPolicy") {
    process.stdout.write(JSON.stringify({
      id: msg.id,
      result: {
        workspace: msg.params.workspace,
        enabled: false,
      },
    }) + "\\n");
    return;
  }

  if (msg.method === "v4/conversation/subscribe") {
    process.stdout.write(JSON.stringify({
      id: msg.id,
      result: {
        ack: {
          subscriptionId: "sub-sessions-index-1",
          mode: "snapshot",
          logEpoch: "epoch-1",
        },
      },
    }) + "\\n");
    return;
  }

  process.stdout.write(JSON.stringify({
    id: msg.id,
    error: { code: -32601, message: "Method not found: " + msg.method },
  }) + "\\n");
});
`;
}

async function createTempFixture() {
  const dir = await mkdtemp(join(tmpdir(), "tcode-cap-race-test-"));
  const workspacePath = join(dir, "workspace");
  const agentScript = join(dir, "fake-agent.mjs");
  const rpcLogPath = join(dir, "rpc.jsonl");
  setDataBaseDir(dir);
  await writeFile(agentScript, createFakeAgentScript(rpcLogPath), "utf8");
  return {
    dir,
    workspacePath,
    agentScript,
    rpcLogPath,
    async cleanup() {
      setDataBaseDir(null);
      await rm(dir, { recursive: true, force: true });
    },
  };
}

function createReadyModelSelectionView(): ModelSelectionView {
  return {
    revision: 1,
    providers: [
      {
        providerId: "p-test",
        providerName: "Test Provider",
        templateId: "test-template",
        config: {} as ModelSelectionView["providers"][number]["config"],
        models: [
          {
            modelId: "m-test",
            config: {} as ModelSelectionView["providers"][number]["models"][number]["config"],
          },
        ],
      },
    ],
  };
}

function createSimulatedWindowsRuntimeHost(hooks?: {
  onBeforeStartResolve?: () => Promise<void>;
}): {
  spawnCount: () => number;
  spawner: NonNullable<
    ConstructorParameters<typeof TCodeAgentProcessManager>[0]
  >["spawnWindowsRuntimeHost"];
} {
  let count = 0;
  return {
    spawnCount: () => count,
    spawner: async (options): Promise<WindowsRuntimeHost> => {
      count += 1;
      const child = spawn(options.command, options.args, {
        cwd: options.cwd,
        env: options.env,
        stdio: ["pipe", "pipe", "pipe"],
      });
      return {
        child,
        get runtimePid() {
          return child.pid;
        },
        async ready() {
          await new Promise((resolve) => setTimeout(resolve, 10));
          return child.pid ?? 10_000 + count;
        },
        async start() {
          await new Promise((resolve) => setTimeout(resolve, 10));
          await hooks?.onBeforeStartResolve?.();
        },
        async close() {
          const closed =
            child.exitCode !== null && child.stdout.destroyed && child.stderr.destroyed
              ? Promise.resolve()
              : new Promise<void>((resolve) => {
                  const timer = setTimeout(resolve, 1000);
                  timer.unref();
                  child.once("close", () => {
                    clearTimeout(timer);
                    resolve();
                  });
                });
          child.stdin.destroy();
          if (!child.killed && child.exitCode === null) {
            child.kill();
          }
          await closed;
        },
        onRootExit(listener) {
          child.once("exit", listener);
        },
      };
    },
  };
}

test("冷启动 available 与 existing-only 订阅并发时，supportsWorktreeCwd 等能力检查仍返回 true 且单进程并发就绪", async () => {
  const fixture = await createTempFixture();
  const { dir, workspacePath, agentScript, rpcLogPath } = fixture;
  const { mkdir } = await import("node:fs/promises");
  await mkdir(workspacePath, { recursive: true });

  const runtimeHost = createSimulatedWindowsRuntimeHost();
  const service = createTCodeAgentService({
    spawnFallbackCwd: dir,
    resolveSessionDirectories: async () => [],
    modelSelectionReadinessSource: {
      async getView() {
        return createReadyModelSelectionView();
      },
    },
    commandResolver: (ctx) => ({
      command: process.execPath,
      args: [agentScript],
      cwd: ctx.workspacePath,
      supportsStorageStartup: false,
    }),
    spawnWindowsRuntimeHost: runtimeHost.spawner,
  });

  // 复现 tcodeTaskIndexSyncer 收到 runtime available 时同步触发 existing-only 订阅的竞态路径。
  let subscribePromise: Promise<unknown> | undefined;
  const disposable = service.onAgentRuntimeLifecycle((event) => {
    if (event.state !== "available") return;
    subscribePromise = service.subscribeSessionsIndexV4({
      workspacePath: event.workspacePath,
      runtimePolicy: "existing-only",
    });
  });

  try {
    const [worktreeSupported, extensionInputSupported, quoteCommentSupported] = await Promise.all([
      service.supportsWorktreeCwd({ workspacePath }),
      service.supportsExtensionInputSource({ workspacePath }),
      service.supportsConversationQuoteComment({ workspacePath }),
    ]);

    assert.equal(worktreeSupported, true);
    assert.equal(extensionInputSupported, true);
    assert.equal(quoteCommentSupported, true);
    assert.equal(runtimeHost.spawnCount(), 1);
    assert.ok(subscribePromise, "onAgentRuntimeLifecycle(available) 应触发 sessions-index 订阅");
    await subscribePromise;

    const rpcEntries = (await readFile(rpcLogPath, "utf8"))
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as { method: string; params?: Record<string, unknown> });
    const capabilityCall = rpcEntries.find((entry) => entry.method === "runtime/capabilities");
    assert.ok(capabilityCall, "应发送 runtime/capabilities 协商请求");
    assert.deepEqual(capabilityCall.params, {
      hostCapabilities: {
        sessionDirectorySource: true,
        sessionWorkspaceRouting: true,
      },
    });
    assert.ok(
      rpcEntries.some((entry) => entry.method === "v4/conversation/subscribe"),
      "existing-only 订阅应在同一条准备好的连接上完成",
    );
  } finally {
    disposable.dispose();
    await service.disposeAllAndWait();
    await fixture.cleanup();
  }
});

test("Windows runtime-host start 尚未放行前，getExistingClient 不暴露未就绪进程且并发 getClient 等待启动完成", async () => {
  const fixture = await createTempFixture();
  const { dir, workspacePath, agentScript } = fixture;
  const { mkdir } = await import("node:fs/promises");
  await mkdir(workspacePath, { recursive: true });

  const startEntered = Promise.withResolvers<void>();
  const releaseStart = Promise.withResolvers<void>();
  const runtimeHost = createSimulatedWindowsRuntimeHost({
    onBeforeStartResolve: async () => {
      startEntered.resolve();
      await releaseStart.promise;
    },
  });

  const manager = new TCodeAgentProcessManager({
    spawnFallbackCwd: dir,
    commandResolver: (ctx) => ({
      command: process.execPath,
      args: [agentScript],
      cwd: ctx.workspacePath,
      supportsStorageStartup: false,
    }),
    spawnWindowsRuntimeHost: runtimeHost.spawner,
  });

  try {
    const firstClientPromise = manager.getClient({ workspacePath });
    await startEntered.promise;

    // 此时 processesByWorkspaceKey 已登记，但 windowsRuntime.start() 尚未返回，onSpawn() 未触发。
    assert.equal(manager.getExistingClient({ workspacePath }), undefined);

    let secondSettled = false;
    const secondClientPromise = manager.getClient({ workspacePath }).then((client) => {
      secondSettled = true;
      return client;
    });
    await new Promise((resolve) => setTimeout(resolve, 25));
    assert.equal(
      secondSettled,
      false,
      "windowsRuntime.start() 未结束前并发 getClient 不应提前返回",
    );

    releaseStart.resolve();
    const [firstClient, secondClient] = await Promise.all([
      firstClientPromise,
      secondClientPromise,
    ]);
    assert.equal(firstClient, secondClient);
    assert.equal(secondSettled, true);
    assert.equal(runtimeHost.spawnCount(), 1);
    assert.equal(manager.getExistingClient({ workspacePath }), firstClient);
  } finally {
    releaseStart.resolve();
    await manager.disposeAllAndWait();
    await fixture.cleanup();
  }
});
