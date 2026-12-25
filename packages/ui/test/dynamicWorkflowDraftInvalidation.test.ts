import assert from "node:assert/strict";
import { register } from "node:module";
import test, { after } from "node:test";
import { JSDOM } from "jsdom";
import { act, createElement } from "react";
import type { DynamicWorkflowMode } from "@tcode/shared";
import type { ITCodeAgentService } from "@tcode/services";

const dom = new JSDOM("<!doctype html><html><body></body></html>");
Object.assign(globalThis, {
  window: dom.window,
  document: dom.window.document,
  HTMLElement: dom.window.HTMLElement,
  Node: dom.window.Node,
  Element: dom.window.Element,
  Event: dom.window.Event,
});
Object.defineProperty(globalThis, "navigator", {
  configurable: true,
  value: dom.window.navigator,
});
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
register(
  `data:text/javascript,${encodeURIComponent(
    `export async function load(url, context, nextLoad) {
  if (/\\.(png|svg|jpe?g|webp|gif)$/.test(url)) {
    return { format: "module", shortCircuit: true, source: 'export default "data:image/png;base64,";' };
  }
  if (url.endsWith(".css")) {
    return { format: "module", shortCircuit: true, source: "export {};" };
  }
  return nextLoad(url, context);
}`,
  )}`,
);

const { createRoot } = await import("react-dom/client");
const { syncDynamicWorkflowUserModeChange, useDynamicWorkflowUserModeSync } =
  await import("../src/hooks/useDynamicWorkflowAvailability.js");
const { useTCodeSessionStore } = await import("../src/store/tcodeSessionStore.js");
const { createDefaultWorkspaceState } = await import("../src/store/tcodeSessionStoreTypes.js");

after(() => {
  dom.window.close();
});

function seedWorkspaces(): void {
  const createSeeded = (version: number) => ({
    ...createDefaultWorkspaceState("glm"),
    draftRuntimeInvalidationVersion: version,
    slashCommands: [{ name: "workflow" } as never],
    pluginUiOpenRequest: {
      requestId: 1,
      invalidationVersion: version,
      workspacePath: "/ws",
    } as never,
  });
  useTCodeSessionStore.setState({
    workspaces: {
      "/ws-a": createSeeded(2),
      "/ws-b": createSeeded(5),
    },
  });
}

function readWorkspaceVersions(): Record<string, number> {
  const workspaces = useTCodeSessionStore.getState().workspaces;
  return Object.fromEntries(
    Object.entries(workspaces).map(([key, workspace]) => [
      key,
      workspace.draftRuntimeInvalidationVersion,
    ]),
  );
}

test("工作流模式切换结束旧加载，晚到的目录与错误不能覆盖当前版本", () => {
  seedWorkspaces();
  const store = useTCodeSessionStore.getState();
  const workspacePath = "/ws-a";
  const read = () => store.getWorkspaceState(workspacePath);
  const result = {
    workspacePath,
    preparedSessionId: "",
    version: "TCode Protocol/1",
    provider: "glm" as const,
    configOptions: [
      {
        id: "mode",
        category: "mode",
        type: "select" as const,
        name: "Mode",
        currentValue: "build",
        options: [{ value: "build", name: "Build" }],
      },
    ],
    slashCommands: [{ name: "workflow", description: "工作流" }],
  };
  const oldVersion = read().draftRuntimeInvalidationVersion;
  store.setConfigOptionsStatus(workspacePath, "loading");
  store.invalidateDraftsForDynamicWorkflowModeChange();
  assert.equal(read().configOptionsStatus, "idle");
  const currentVersion = read().draftRuntimeInvalidationVersion;
  assert.equal(currentVersion, oldVersion + 1);

  const changes: string[] = [];
  const unsubscribe = useTCodeSessionStore.subscribe(() => {
    changes.push(
      `${read().configOptionsStatus}:${read().configOptions?.length}:${read().slashCommands.length}`,
    );
  });
  try {
    store.applyWorkspaceCatalog({ ...result, slashCommands: [] }, currentVersion);
    store.applyWorkspaceCatalog(result, oldVersion);
    store.setConfigOptionsStatus(workspacePath, "error", undefined, oldVersion);
    assert.deepEqual(changes, ["ready:1:0"]);
    assert.equal(read().emptySlashCatalogVersion, currentVersion);
  } finally {
    unsubscribe();
  }
  store.setSlashCommands(workspacePath, result.slashCommands);
  assert.equal(read().emptySlashCatalogVersion, undefined);
  assert.equal(read().slashCommands[0]?.name, "workflow");

  store.applyWorkspaceCatalog({ ...result, slashCommands: [] }, 0, "remote-a");
  assert.equal(store.getWorkspaceState(workspacePath, "remote-a").emptySlashCatalogVersion, 0);
  assert.equal(read().slashCommands[0]?.name, "workflow");
  store.setConfigOptionsStatus(workspacePath, "loading", "remote-a");
  store.invalidateDraftRuntime(workspacePath, "remote-a");
  assert.equal(store.getWorkspaceState(workspacePath, "remote-a").configOptionsStatus, "idle");
  assert.equal(read().configOptionsStatus, "ready");
});

test("单轮同步严格按 Host 同步 → 作废草稿 → 重读快照执行，并清空 slash 目录与插件打开请求", async () => {
  seedWorkspaces();
  const events: string[] = [];
  const service = {
    syncDynamicWorkflowUserMode: async (payload: { mode?: DynamicWorkflowMode }) => {
      events.push(
        `sync:start:${payload.mode ?? "disabled"}:v${useTCodeSessionStore.getState().workspaces["/ws-a"]!.draftRuntimeInvalidationVersion}`,
      );
      events.push(`sync:end:${payload.mode ?? "disabled"}`);
    },
  } as unknown as ITCodeAgentService;

  await syncDynamicWorkflowUserModeChange({
    userMode: "onDemand",
    tcodeAgentService: service,
    reload: async (reloadedService) => {
      const state = useTCodeSessionStore.getState();
      events.push(
        `reload:start:${reloadedService === service}:v${state.workspaces["/ws-a"]!.draftRuntimeInvalidationVersion}:slash${state.workspaces["/ws-a"]!.slashCommands.length}:plugin${String(state.workspaces["/ws-a"]!.pluginUiOpenRequest)}`,
      );
      events.push("reload:end");
    },
  });

  assert.deepEqual(events, [
    "sync:start:onDemand:v2",
    "sync:end:onDemand",
    "reload:start:true:v3:slash0:pluginnull",
    "reload:end",
  ]);
  assert.deepEqual(readWorkspaceVersions(), { "/ws-a": 3, "/ws-b": 6 });
});

test("Host 同步失败仍作废草稿并重读快照", async () => {
  seedWorkspaces();
  const events: string[] = [];
  const service = {
    syncDynamicWorkflowUserMode: async () => {
      events.push("sync");
      throw new Error("Host 暂不可用");
    },
  } as unknown as ITCodeAgentService;

  await syncDynamicWorkflowUserModeChange({
    userMode: "alwaysOn",
    tcodeAgentService: service,
    reload: async () => {
      events.push(
        `reload:v${useTCodeSessionStore.getState().workspaces["/ws-a"]!.draftRuntimeInvalidationVersion}`,
      );
    },
  });

  assert.deepEqual(events, ["sync", "reload:v3"]);
  assert.deepEqual(readWorkspaceVersions(), { "/ws-a": 3, "/ws-b": 6 });
});

test("模式连续切换时串行排队：旧 reload 未完成前不开始下一轮同步与作废", async () => {
  seedWorkspaces();
  const events: string[] = [];
  const reloadGates: Array<() => void> = [];
  let currentMode: DynamicWorkflowMode = "disabled";
  let reloadCount = 0;
  const service = {
    syncDynamicWorkflowUserMode: async (payload: { mode?: DynamicWorkflowMode }) => {
      currentMode = payload.mode ?? "disabled";
      events.push(`sync:${currentMode}`);
    },
    getDynamicWorkflowClientConfig: async () => {
      reloadCount += 1;
      const modeAtStart = currentMode;
      const version =
        useTCodeSessionStore.getState().workspaces["/ws-a"]!.draftRuntimeInvalidationVersion;
      events.push(`reload:start:${modeAtStart}:v${version}`);
      if (reloadCount === 1) {
        await new Promise<void>((resolve) => {
          reloadGates.push(resolve);
        });
      }
      events.push(`reload:end:${modeAtStart}`);
      return {
        mode: modeAtStart,
        offeredMode: modeAtStart,
        enabled: modeAtStart !== "disabled",
        source: "server",
      };
    },
  } as unknown as ITCodeAgentService;

  function Probe(props: { userMode: DynamicWorkflowMode; tcodeAgentService: ITCodeAgentService }) {
    useDynamicWorkflowUserModeSync({
      settingsLoaded: true,
      userMode: props.userMode,
      tcodeAgentService: props.tcodeAgentService,
    });
    return null;
  }

  const container = dom.window.document.createElement("div");
  dom.window.document.body.appendChild(container);
  const root = createRoot(container);
  try {
    await act(async () => {
      root.render(createElement(Probe, { userMode: "disabled", tcodeAgentService: service }));
    });
    assert.deepEqual(events, [], "首次读到的用户选择只是基线，不触发同步或作废");

    await act(async () => {
      root.render(createElement(Probe, { userMode: "onDemand", tcodeAgentService: service }));
      await Promise.resolve();
      await Promise.resolve();
    });
    assert.deepEqual(events, ["sync:onDemand", "reload:start:onDemand:v3"]);
    assert.equal(reloadGates.length, 1);

    // 旧 reload 仍挂起时切到新模式：新同步必须排在队尾，不能提前作废或并跑。
    await act(async () => {
      root.render(createElement(Probe, { userMode: "alwaysOn", tcodeAgentService: service }));
      await Promise.resolve();
      await Promise.resolve();
    });
    assert.deepEqual(events, ["sync:onDemand", "reload:start:onDemand:v3"]);
    assert.deepEqual(readWorkspaceVersions(), { "/ws-a": 3, "/ws-b": 6 });

    await act(async () => {
      reloadGates.shift()?.();
      await Promise.resolve();
      await Promise.resolve();
    });

    assert.deepEqual(events, [
      "sync:onDemand",
      "reload:start:onDemand:v3",
      "reload:end:onDemand",
      "sync:alwaysOn",
      "reload:start:alwaysOn:v4",
      "reload:end:alwaysOn",
    ]);
    assert.deepEqual(readWorkspaceVersions(), { "/ws-a": 4, "/ws-b": 7 });
  } finally {
    await act(async () => {
      root.unmount();
    });
    container.remove();
  }
});
