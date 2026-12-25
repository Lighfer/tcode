import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { setDataBaseDir } from "../src/paths.js";
import { createTCodeAgentService } from "../src/tcode-agent/tcodeAgentService.js";
import type { WindowsRuntimeHost } from "../src/windows-runtime-host/contract.js";

function createFakeAgentScript(rpcLogPath: string): string {
  return `
import { appendFileSync } from "node:fs";
import readline from "node:readline";

const rpcLogPath = ${JSON.stringify(rpcLogPath)};
const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });

function preview(sessionId) {
  return {
    sessionId,
    revision: "rev-" + sessionId,
    sessionIds: [sessionId],
    forks: [],
    retainedArtifacts: [],
    deletedFiles: 0,
    completed: false,
    incomplete: false,
  };
}

function reply(msg, result) {
  process.stdout.write(JSON.stringify({ id: msg.id, result }) + "\\n");
}

function fail(msg, code, message) {
  process.stdout.write(JSON.stringify({ id: msg.id, error: { code, message } }) + "\\n");
}

rl.on("line", (line) => {
  if (!line.trim()) return;
  const msg = JSON.parse(line);
  if (typeof msg.id === "undefined") return;
  appendFileSync(rpcLogPath, JSON.stringify({ method: msg.method, params: msg.params }) + "\\n");

  if (msg.method === "runtime/capabilities") {
    const hostCaps = msg.params?.hostCapabilities ?? {};
    reply(msg, {
      pluginDiscoveryUi: true,
      sessionLifecycleWorkspace: true,
      sessionDirectorySource: Boolean(hostCaps.sessionDirectorySource),
      sessionWorkspaceRouting: Boolean(hostCaps.sessionWorkspaceRouting),
      independentPlanState: true,
      worktreeCwd: true,
      extensionInputSource: true,
      conversationQuoteComment: true,
    });
    return;
  }
  if (msg.method === "workspace/updateInteractionPreferences") {
    reply(msg, {
      workspace: msg.params.workspace,
      askUserQuestionAutoResolutionEnabled: false,
      snoozedInteractionCount: 0,
    });
    return;
  }
  if (msg.method === "workspace/updateModelIoPreferences") {
    reply(msg, {
      workspace: msg.params.workspace,
      fullRetentionEnabled: false,
      updatedSessionCount: 0,
    });
    return;
  }
  if (msg.method === "workspace/updateDynamicWorkflowPolicy") {
    reply(msg, { workspace: msg.params.workspace, enabled: false });
    return;
  }
  if (msg.method === "v4/storage/sessionData/deletionPreviewBatch") {
    const items = msg.params.items;
    if (items.some((item) => item.sessionId.startsWith("fallback"))) {
      fail(msg, -32601, "Method not found");
      return;
    }
    if (items.some((item) => item.sessionId === "mismatch")) {
      reply(msg, { results: [{ preview: preview(items[0].sessionId) }] });
      return;
    }
    reply(msg, {
      results: items.map((item) => ({ preview: preview(item.sessionId) })),
    });
    return;
  }
  if (msg.method === "v4/storage/sessionData/deletionPreview") {
    if (msg.params.sessionId === "single-error") {
      fail(msg, -32603, "session-data.identity-mismatch");
      return;
    }
    reply(msg, preview(msg.params.sessionId));
    return;
  }
  fail(msg, -32601, "Method not found: " + msg.method);
});
`;
}

function createSimulatedWindowsRuntimeHost(): NonNullable<
  ConstructorParameters<
    typeof import("../src/tcode-agent/tcodeAgentProcessManager.js").TCodeAgentProcessManager
  >[0]
>["spawnWindowsRuntimeHost"] {
  let count = 0;
  return async (options): Promise<WindowsRuntimeHost> => {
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
        try {
          child.kill();
        } catch {
          // 子进程可能已经退出。
        }
        await closed;
      },
    };
  };
}

async function withService(
  run: (service: ReturnType<typeof createTCodeAgentService>, rpcLogPath: string) => Promise<void>,
): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), "tcode-session-deletion-batch-"));
  const rpcLogPath = join(dir, "rpc.jsonl");
  const agentScript = join(dir, "fake-agent.mjs");
  setDataBaseDir(dir);
  await writeFile(agentScript, createFakeAgentScript(rpcLogPath), "utf8");
  const service = createTCodeAgentService({
    spawnFallbackCwd: dir,
    commandResolver: (ctx) => ({
      command: process.execPath,
      args: [agentScript],
      cwd: ctx.workspacePath,
      supportsStorageStartup: false,
    }),
    spawnWindowsRuntimeHost: createSimulatedWindowsRuntimeHost(),
  });
  try {
    await run(service, rpcLogPath);
  } finally {
    await service.disposeAllAndWait();
    setDataBaseDir(null);
    await rm(dir, { recursive: true, force: true });
  }
}

function readRpcLog(
  path: string,
): Promise<Array<{ method: string; params?: Record<string, any> }>> {
  return readFile(path, "utf8").then((text) =>
    text
      .trim()
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line) as { method: string; params?: Record<string, any> }),
  );
}

test("批量预检同源分片调用 batch，结果严格按原顺序返回", async () => {
  await withService(async (service, rpcLogPath) => {
    const workspace = { workspacePath: "/repo/a", workspaceIdentity: "id-a" };
    const items = Array.from({ length: 101 }, (_, index) => ({
      sessionId: `session_${index}`,
      workspace,
    }));
    const result = await service.previewSessionDeletions!({ items });

    assert.equal(result.results.length, 101);
    assert.deepEqual(
      result.results.map((item) => ("preview" in item ? item.preview.sessionId : item.error.code)),
      items.map((item) => item.sessionId),
    );
    const log = await readRpcLog(rpcLogPath);
    const batchCalls = log.filter(
      (entry) => entry.method === "v4/storage/sessionData/deletionPreviewBatch",
    );
    assert.equal(batchCalls.length, 2);
    assert.deepEqual(
      batchCalls.map((entry) => entry.params?.items?.length),
      [100, 1],
    );
    assert.equal(
      log.some((entry) => entry.method === "v4/storage/sessionData/deletionPreview"),
      false,
    );
  });
});

test("旧 CLI 对批量方法返回 -32601 时逐项降级，单项失败不影响其他项顺序", async () => {
  await withService(async (service, rpcLogPath) => {
    const workspace = { workspacePath: "/repo/a", workspaceIdentity: "id-a" };
    const items = ["fallback-a", "single-error", "fallback-c"].map((sessionId) => ({
      sessionId,
      workspace,
    }));
    const result = await service.previewSessionDeletions!({ items });

    assert.deepEqual(
      result.results.map((item) =>
        "preview" in item ? { sessionId: item.preview.sessionId } : { error: item.error.code },
      ),
      [
        { sessionId: "fallback-a" },
        { error: "session-data.identity-mismatch" },
        { sessionId: "fallback-c" },
      ],
    );
    const log = await readRpcLog(rpcLogPath);
    assert.equal(
      log.filter((entry) => entry.method === "v4/storage/sessionData/deletionPreviewBatch").length,
      1,
    );
    assert.deepEqual(
      log
        .filter((entry) => entry.method === "v4/storage/sessionData/deletionPreview")
        .map((entry) => entry.params?.sessionId),
      ["fallback-a", "single-error", "fallback-c"],
    );
  });
});

test("批量结果数量与请求不符时整组按不可用返回", async () => {
  await withService(async (service) => {
    const workspace = { workspacePath: "/repo/a", workspaceIdentity: "id-a" };
    const items = ["mismatch", "other"].map((sessionId) => ({ sessionId, workspace }));
    const result = await service.previewSessionDeletions!({ items });

    assert.deepEqual(result.results, [
      { error: { code: "session-data.unavailable" } },
      { error: { code: "session-data.unavailable" } },
    ]);
  });
});
