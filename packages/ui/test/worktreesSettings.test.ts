import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import test from "node:test";
import {
  buildRemoteWorkspaceIdentity,
  MANAGED_WORKTREE_UNSUPPORTED_DEVICE_ERROR,
  type EditorInfo,
  type IPlatformService,
  type ManagedWorktreeInventoryEntry,
  type RemoteTarget,
} from "@tcode/shared";
import type { IServiceAccessor } from "@tcode/services";
import { TooltipProvider } from "../src/components/ui/tooltip.js";
import { PlatformProvider } from "../src/hooks/usePlatform.js";
import { ServiceProvider } from "../src/hooks/useServices.js";
import { TCodeIntlProvider } from "../src/i18n/IntlProvider.js";
import {
  shouldConfirmWorktreeRemovalForce,
  WorktreesSettingsSection,
} from "../src/managed-worktrees/WorktreesSettingsSection.js";
import { WorktreeInventoryRow } from "../src/managed-worktrees/WorktreeInventoryRow.js";
import type { IManagedWorktreeInventoryService } from "../src/managed-worktrees/contract.js";
import { useWorktreeInventory } from "../src/managed-worktrees/useWorktreeInventory.js";
import {
  projectWorktreeDevices,
  resolveInitialWorktreeDeviceKey,
  worktreeDeviceKeyForTarget,
  worktreeDeviceMatchesTarget,
  type WorktreeDevice,
} from "../src/managed-worktrees/worktreeDevices.js";
import {
  groupWorktreeEntries,
  sumWorktreeUsage,
  UNASSIGNED_WORKTREE_PROJECT,
} from "../src/managed-worktrees/worktreeInventoryGroups.js";
import {
  describeInventoryError,
  useWorktreeOpenActions,
  worktreeTitle,
  type WorktreeOpenActions,
} from "../src/managed-worktrees/worktreeInventoryRowModel.js";
import { TabStoreProvider } from "../src/store/TabStoreProvider.js";
import {
  unregisterRemoteWorkspaceSession,
  registerRemoteWorkspaceSession,
  useRemoteWorkspaceSessionStore,
} from "../src/store/remoteWorkspaceSessionStore.js";

const SSH_TARGET: RemoteTarget = {
  kind: "ssh",
  host: "dev.example",
  port: 22,
  username: "coder",
};
const WSL_DEFAULT_TARGET: RemoteTarget = { kind: "wsl", distro: "Ubuntu" };
const WSL_USER_TARGET: RemoteTarget = { kind: "wsl", distro: "Ubuntu", user: "dev" };
const DOCKER_TARGET: RemoteTarget = { kind: "docker", container: "tcode-dev" };

function makeEntry(
  overrides: Partial<ManagedWorktreeInventoryEntry> & { path: string },
): ManagedWorktreeInventoryEntry {
  return {
    bucket: "3f2a",
    name: "repo",
    sourceRoot: "/srv/repo",
    state: "ok",
    head: "abcdef123456",
    branchName: null,
    commitSubject: "init",
    dirty: false,
    createdAt: 1000,
    supportsConfirmedTaskRemoval: true,
    creating: false,
    removal: null,
    project: { id: "project-1", name: "项目一" },
    tasks: [],
    ...overrides,
  };
}

function makeInventoryService(handlers: {
  list: () => Promise<ManagedWorktreeInventoryEntry[]>;
  measure?: (path: string) => Promise<{ bytes: number; lastModifiedAt: number | null } | null>;
  remove?: (params: {
    path: string;
    force?: boolean;
    confirmedTaskIds?: readonly string[];
  }) => Promise<{ ok: true } | { ok: false; error: { code: "worktree-in-use"; detail: string } }>;
}) {
  const listeners = new Set<() => void>();
  const measureCalls: string[] = [];
  const removeCalls: Array<{
    path: string;
    force?: boolean;
    confirmedTaskIds?: readonly string[];
  }> = [];
  const service: IManagedWorktreeInventoryService = {
    listWorktrees: handlers.list,
    async measureWorktree({ path }) {
      measureCalls.push(path);
      return handlers.measure ? await handlers.measure(path) : { bytes: 1, lastModifiedAt: 1 };
    },
    async removeWorktree(params) {
      removeCalls.push(params);
      return handlers.remove ? await handlers.remove(params) : { ok: true };
    },
    async pruneWorktrees() {},
    onDidChangeWorktrees(listener) {
      listeners.add(listener);
      return { dispose: () => listeners.delete(listener) };
    },
  };
  return {
    service,
    measureCalls,
    removeCalls,
    emitChange() {
      for (const listener of listeners) listener();
    },
    listenerCount: () => listeners.size,
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

function flushTasks(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function createDomEnvironment() {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
    url: "http://localhost/",
  });
  const previous = {
    window: globalThis.window,
    document: globalThis.document,
    HTMLElement: globalThis.HTMLElement,
    Event: globalThis.Event,
    navigator: Object.getOwnPropertyDescriptor(globalThis, "navigator"),
    actEnvironment: (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT,
  };
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    HTMLElement: dom.window.HTMLElement,
    Event: dom.window.Event,
  });
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: dom.window.navigator,
  });
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  return {
    dom,
    restore() {
      if (previous.window) Object.assign(globalThis, { window: previous.window });
      else delete (globalThis as { window?: unknown }).window;
      if (previous.document) Object.assign(globalThis, { document: previous.document });
      else delete (globalThis as { document?: unknown }).document;
      if (previous.HTMLElement) Object.assign(globalThis, { HTMLElement: previous.HTMLElement });
      else delete (globalThis as { HTMLElement?: unknown }).HTMLElement;
      if (previous.Event) Object.assign(globalThis, { Event: previous.Event });
      else delete (globalThis as { Event?: unknown }).Event;
      if (previous.navigator) Object.defineProperty(globalThis, "navigator", previous.navigator);
      else delete (globalThis as { navigator?: unknown }).navigator;
      (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
        previous.actEnvironment;
      dom.window.close();
    },
  };
}

const TEST_EDITORS: EditorInfo[] = [
  { id: "vscode", name: "VS Code", iconDataUrl: "" },
  { id: "explorer", name: "Explorer", iconDataUrl: "" },
  { id: "notepad", name: "Notepad", iconDataUrl: "" },
];

const TEST_PLATFORM = {
  getInstalledEditors: async () => TEST_EDITORS,
  openInEditor: async () => ({ success: true }),
  openInFileManager: async () => ({ success: true }),
} as unknown as IPlatformService;

function wrapProviders(services: IServiceAccessor, children: ReturnType<typeof createElement>) {
  return createElement(
    TCodeIntlProvider,
    { initialLocale: "zh-CN" },
    createElement(
      TooltipProvider,
      null,
      createElement(
        PlatformProvider,
        { platform: TEST_PLATFORM },
        createElement(
          ServiceProvider,
          { services },
          createElement(TabStoreProvider, null, children),
        ),
      ),
    ),
  );
}

test("设备聚合覆盖本地与 SSH/WSL/Docker，同设备去重并优先保留 inventory", () => {
  const localInventory = { tag: "local" } as unknown as IManagedWorktreeInventoryService;
  const sshInventory = { tag: "ssh" } as unknown as IManagedWorktreeInventoryService;
  const sessions = {
    "ssh-no-inventory": {
      sessionId: "ssh-no-inventory",
      target: { ...SSH_TARGET },
      services: {} as IServiceAccessor,
    },
    "ssh-with-inventory": {
      sessionId: "ssh-with-inventory",
      target: { ...SSH_TARGET },
      services: { managedWorktreeInventoryService: sshInventory } as IServiceAccessor,
    },
    "wsl-default": {
      sessionId: "wsl-default",
      target: WSL_DEFAULT_TARGET,
      services: {} as IServiceAccessor,
    },
    "wsl-user": {
      sessionId: "wsl-user",
      target: WSL_USER_TARGET,
      services: {} as IServiceAccessor,
    },
    docker: {
      sessionId: "docker",
      target: DOCKER_TARGET,
      services: {} as IServiceAccessor,
    },
  };
  const devices = projectWorktreeDevices({
    localInventory,
    localLabel: "本机",
    sessions,
  });
  assert.equal(devices.length, 5);
  assert.deepEqual(devices[0], {
    key: "local",
    kind: "local",
    label: "本机",
    inventory: localInventory,
  });
  const sshDevice = devices.find((device) => device.key === worktreeDeviceKeyForTarget(SSH_TARGET));
  assert.equal(sshDevice?.kind, "remote");
  if (sshDevice?.kind === "remote") {
    assert.equal(sshDevice.label, "dev.example");
    assert.equal(sshDevice.subtitle, "SSH · coder@dev.example:22");
    assert.equal(sshDevice.inventory, sshInventory);
  }
  assert.ok(
    devices.some((device) => device.key === worktreeDeviceKeyForTarget(WSL_DEFAULT_TARGET)),
  );
  assert.ok(devices.some((device) => device.key === worktreeDeviceKeyForTarget(WSL_USER_TARGET)));
  assert.ok(devices.some((device) => device.key === worktreeDeviceKeyForTarget(DOCKER_TARGET)));
  assert.notEqual(
    worktreeDeviceKeyForTarget(WSL_DEFAULT_TARGET),
    worktreeDeviceKeyForTarget(WSL_USER_TARGET),
  );

  const sshIdentity = buildRemoteWorkspaceIdentity("/srv/app", SSH_TARGET);
  const wslIdentity = buildRemoteWorkspaceIdentity("/srv/app", WSL_USER_TARGET);
  assert.equal(
    resolveInitialWorktreeDeviceKey({
      devices,
      initialTarget: {
        projectId: "project-1",
        projectName: "项目一",
        workspacePath: "/srv/app",
        workspaceIdentity: sshIdentity,
      },
    }),
    worktreeDeviceKeyForTarget(SSH_TARGET),
  );
  assert.equal(
    resolveInitialWorktreeDeviceKey({
      devices,
      activeWorkspaceIdentity: wslIdentity,
    }),
    worktreeDeviceKeyForTarget(WSL_USER_TARGET),
  );
  assert.equal(resolveInitialWorktreeDeviceKey({ devices }), "local");
  assert.equal(
    resolveInitialWorktreeDeviceKey({
      devices,
      initialTarget: {
        projectId: "project-1",
        projectName: "项目一",
        workspacePath: "/srv/app",
      },
    }),
    "local",
  );

  const legacyDevice: WorktreeDevice = {
    key: "remote:server:legacy-id",
    kind: "remote",
    label: "legacy",
    subtitle: "legacy",
    target: SSH_TARGET,
  };
  assert.equal(
    worktreeDeviceMatchesTarget(legacyDevice, {
      projectId: "p",
      projectName: "P",
      workspacePath: "/srv/app",
      sourceServerId: "legacy-id",
    }),
    true,
  );
  assert.equal(
    worktreeDeviceMatchesTarget(legacyDevice, {
      projectId: "p",
      projectName: "P",
      workspacePath: "/srv/app",
      workspaceIdentity: buildRemoteWorkspaceIdentity("/srv/app", SSH_TARGET),
    }),
    false,
  );
});

test("分组、占用汇总与错误文案只依据结构化字段", () => {
  const now = 5_000;
  const older = makeEntry({
    path: "/wt/a-old",
    createdAt: 1,
    project: { id: "p-a", name: "A 项目" },
  });
  const newer = makeEntry({
    path: "/wt/a-new",
    createdAt: 3,
    project: { id: "p-a", name: "A 项目" },
  });
  const other = makeEntry({
    path: "/wt/b",
    createdAt: 2,
    project: { id: "p-b", name: "B 项目" },
  });
  const unassigned = makeEntry({ path: "/wt/none", createdAt: 4, project: null });
  const groups = groupWorktreeEntries([older, other, newer, unassigned], "未关联项目");
  assert.deepEqual(
    groups.map((group) => group.key),
    ["p-a", "p-b", UNASSIGNED_WORKTREE_PROJECT],
  );
  assert.deepEqual(
    groups[0]?.entries.map((entry) => entry.path),
    ["/wt/a-new", "/wt/a-old"],
  );

  const missing = makeEntry({ path: "/wt/missing", state: "missing", createdAt: 0 });
  const removing = makeEntry({
    path: "/wt/removing",
    createdAt: 0,
    removal: { status: "removing" },
  });
  assert.equal(sumWorktreeUsage([older, newer], new Map([["/wt/a-old", { bytes: 10 }]])), null);
  assert.equal(
    sumWorktreeUsage(
      [older, newer, missing, removing],
      new Map([
        ["/wt/a-old", { bytes: 10 }],
        ["/wt/a-new", { bytes: 20 }],
        ["/wt/missing", { bytes: 100 }],
        ["/wt/removing", { bytes: 100 }],
      ]),
    ),
    30,
  );
  assert.equal(sumWorktreeUsage([], new Map()), 0);

  const intl = {
    formatMessage: (descriptor: { id: string }, values?: Record<string, string | number>) =>
      values ? `${descriptor.id}:${Object.values(values).join(",")}` : descriptor.id,
  } as Parameters<typeof describeInventoryError>[0];
  assert.deepEqual(describeInventoryError(intl, { code: "worktree-dirty" }), {
    message: "git.managedWorktree.manage.error.dirty",
  });
  assert.deepEqual(describeInventoryError(intl, { code: "worktree-in-use", detail: "tasks" }), {
    message: "git.managedWorktree.manage.error.tasks",
  });
  assert.deepEqual(describeInventoryError(intl, { code: "worktree-in-use", detail: "removing" }), {
    message: "git.managedWorktree.manage.error.removing",
  });
  assert.deepEqual(describeInventoryError(intl, { code: "git-failed", detail: "boom" }), {
    message: "git.managedWorktree.manage.error.generic",
    detail: "boom",
  });
  assert.equal(
    worktreeTitle(
      intl,
      makeEntry({
        path: "/wt/t",
        tasks: [
          {
            taskId: "t1",
            workspacePath: "/srv/repo",
            title: "任务标题",
            archived: false,
            createdAt: now,
          },
        ],
      }),
    ),
    "任务标题",
  );
  assert.equal(
    worktreeTitle(intl, makeEntry({ path: "/wt/t", name: "repo", bucket: "3f2a" })),
    "git.managedWorktree.name:repo,3f2a",
  );
});

test("打开方式按设备降级，远端任务带当前设备 identity，本机不带 identity", async () => {
  const env = createDomEnvironment();
  try {
    const container = env.dom.window.document.getElementById("root") as HTMLElement;
    const root = createRoot(container);
    let latest: WorktreeOpenActions | undefined;
    function Probe({ device }: { device: WorktreeDevice }) {
      latest = useWorktreeOpenActions(device);
      return null;
    }
    const render = async (device: WorktreeDevice) => {
      await act(async () => {
        root.render(
          createElement(
            TCodeIntlProvider,
            { initialLocale: "zh-CN" },
            createElement(
              PlatformProvider,
              { platform: TEST_PLATFORM },
              createElement(Probe, { device }),
            ),
          ),
        );
      });
      await act(async () => {
        await flushTasks();
      });
    };
    try {
      const localDevice: WorktreeDevice = { key: "local", kind: "local", label: "本机" };
      await render(localDevice);
      assert.equal(latest?.editor?.id, "vscode");
      assert.equal(latest?.canReveal, true);
      assert.equal(latest?.remoteTarget, undefined);
      assert.deepEqual(
        latest?.toTaskTarget({
          taskId: "task-1",
          workspacePath: "/srv/repo",
          title: "",
          archived: false,
          createdAt: 1,
        }),
        { workspacePath: "/srv/repo", taskId: "task-1" },
      );

      const sshDevice: WorktreeDevice = {
        key: worktreeDeviceKeyForTarget(SSH_TARGET),
        kind: "remote",
        label: "SSH",
        subtitle: "SSH",
        target: SSH_TARGET,
      };
      await render(sshDevice);
      assert.equal(latest?.editor?.id, "vscode");
      assert.equal(latest?.canReveal, false);
      assert.equal(latest?.remoteTarget?.kind, "ssh");
      assert.equal(
        latest?.toTaskTarget({
          taskId: "task-1",
          workspacePath: "/srv/repo",
          title: "",
          archived: false,
          createdAt: 1,
        }).workspaceIdentity,
        buildRemoteWorkspaceIdentity("/srv/repo", SSH_TARGET),
      );

      const wslDevice: WorktreeDevice = {
        key: worktreeDeviceKeyForTarget(WSL_USER_TARGET),
        kind: "remote",
        label: "WSL",
        subtitle: "WSL",
        target: WSL_USER_TARGET,
      };
      await render(wslDevice);
      assert.equal(latest?.editor?.id, "vscode");
      assert.equal(latest?.canReveal, true);
      assert.equal(latest?.remoteTarget?.kind, "wsl");
      assert.equal(
        latest?.toTaskTarget({
          taskId: "task-1",
          workspacePath: "/srv/repo",
          title: "",
          archived: false,
          createdAt: 1,
        }).workspaceIdentity,
        buildRemoteWorkspaceIdentity("/srv/repo", WSL_USER_TARGET),
      );

      const dockerDevice: WorktreeDevice = {
        key: worktreeDeviceKeyForTarget(DOCKER_TARGET),
        kind: "remote",
        label: "Docker",
        subtitle: "Docker",
        target: DOCKER_TARGET,
      };
      await render(dockerDevice);
      assert.equal(latest?.editor, null);
      assert.equal(latest?.canReveal, false);
      assert.equal(latest?.remoteTarget?.kind, "docker");
      assert.equal(
        latest?.toTaskTarget({
          taskId: "task-1",
          workspacePath: "/srv/repo",
          title: "",
          archived: false,
          createdAt: 1,
        }).workspaceIdentity,
        buildRemoteWorkspaceIdentity("/srv/repo", DOCKER_TARGET),
      );
    } finally {
      await act(async () => {
        root.unmount();
      });
    }
  } finally {
    env.restore();
  }
});

test("inventory hook 合并变化事件重读、逐个测占用、删除后重读并回显拒绝与不支持", async () => {
  const env = createDomEnvironment();
  try {
    const entryA = makeEntry({ path: "/wt/a" });
    const entryB = makeEntry({ path: "/wt/b", state: "missing", sourceRoot: null });
    const entryC = makeEntry({
      path: "/wt/c",
      tasks: [
        {
          taskId: "task-c-1",
          workspacePath: "/srv/repo",
          title: "任务 C",
          archived: false,
          createdAt: 1,
        },
      ],
    });
    let listResult: ManagedWorktreeInventoryEntry[] = [entryA, entryB];
    let listImpl: () => Promise<ManagedWorktreeInventoryEntry[]> = async () => listResult;
    let listCalls = 0;
    let removeResult: Awaited<
      ReturnType<NonNullable<Parameters<typeof makeInventoryService>[0]["remove"]>>
    > = {
      ok: true,
    };
    const fake = makeInventoryService({
      list: async () => {
        listCalls += 1;
        return await listImpl();
      },
      measure: async (path) => ({ bytes: path.length * 10, lastModifiedAt: 123 }),
      remove: async () => removeResult,
    });

    const container = env.dom.window.document.getElementById("root") as HTMLElement;
    const root = createRoot(container);
    type HookValue = ReturnType<typeof useWorktreeInventory>;
    let latest: HookValue | undefined;
    function Probe() {
      latest = useWorktreeInventory(fake.service);
      return null;
    }
    try {
      await act(async () => {
        root.render(
          createElement(TCodeIntlProvider, { initialLocale: "zh-CN" }, createElement(Probe)),
        );
      });
      await act(async () => {
        await flushTasks();
      });
      assert.equal(latest?.entries?.length, 2);
      assert.equal(latest?.loading, false);
      assert.equal(latest?.error, null);
      await act(async () => {
        await flushTasks();
      });
      assert.deepEqual(fake.measureCalls, ["/wt/a"]);
      assert.equal(latest?.usage.get("/wt/a")?.bytes, 50);

      listResult = [entryA, entryB, entryC];
      await act(async () => {
        fake.emitChange();
        await flushTasks();
      });
      assert.equal(listCalls, 2);
      assert.equal(latest?.entries?.length, 3);
      await act(async () => {
        await flushTasks();
      });
      assert.deepEqual(fake.measureCalls, ["/wt/a", "/wt/c"]);
      assert.equal(listCalls, 2);

      // 删除请求被接受后，不依赖事件也会主动重读一次。
      listResult = [entryA, entryB, { ...entryC, removal: { status: "removing" } }];
      await act(async () => {
        await latest!.remove(entryC, true);
        await flushTasks();
      });
      assert.deepEqual(fake.removeCalls[0], {
        path: "/wt/c",
        force: true,
        confirmedTaskIds: ["task-c-1"],
      });
      assert.equal(listCalls >= 3, true);

      // 普通删除不发送 force/confirmedTaskIds；失败结果写入对应行错误。
      removeResult = {
        ok: false,
        error: { code: "worktree-in-use", detail: "tasks" },
      };
      await act(async () => {
        await latest!.remove(entryA, false);
        await flushTasks();
      });
      assert.deepEqual(fake.removeCalls[1], { path: "/wt/a" });
      assert.deepEqual(latest?.rowErrors.get("/wt/a"), {
        code: "worktree-in-use",
        detail: "tasks",
      });
      assert.equal(latest?.localRemovals.has("/wt/a"), false);

      // 突发变化事件在当前读取完成后只补读一次。
      const pending = deferred<ManagedWorktreeInventoryEntry[]>();
      let pendingCalls = 0;
      listImpl = () => {
        pendingCalls += 1;
        return pendingCalls === 1 ? pending.promise : Promise.resolve([entryA]);
      };
      const callsBeforeBurst = listCalls;
      await act(async () => {
        fake.emitChange();
        fake.emitChange();
      });
      await act(async () => {
        pending.resolve([entryB]);
        await flushTasks();
      });
      assert.equal(listCalls - callsBeforeBurst, 2);
      assert.equal(latest?.entries?.[0]?.path, "/wt/a");

      // 卸载后不再写回迟到结果，并释放事件订阅。
      const late = deferred<ManagedWorktreeInventoryEntry[]>();
      listImpl = () => late.promise;
      const callsBeforeUnmount = listCalls;
      await act(async () => {
        root.render(
          createElement(TCodeIntlProvider, { initialLocale: "zh-CN" }, createElement(Probe)),
        );
      });
      await act(async () => {
        root.unmount();
      });
      await act(async () => {
        late.resolve([entryA]);
        await flushTasks();
      });
      assert.equal(fake.listenerCount(), 0);
      assert.equal(listCalls, callsBeforeUnmount);
    } finally {
      // unmount 可能已执行；再次调用是幂等的。
      await act(async () => {
        root.unmount();
      });
    }

    const unsupported = makeInventoryService({
      list: async () => {
        throw new Error(MANAGED_WORKTREE_UNSUPPORTED_DEVICE_ERROR);
      },
    });
    const secondRoot = createRoot(container);
    let unsupportedValue: HookValue | undefined;
    function UnsupportedProbe() {
      unsupportedValue = useWorktreeInventory(unsupported.service);
      return null;
    }
    try {
      await act(async () => {
        secondRoot.render(
          createElement(
            TCodeIntlProvider,
            { initialLocale: "zh-CN" },
            createElement(UnsupportedProbe),
          ),
        );
      });
      await act(async () => {
        await flushTasks();
      });
      assert.equal(unsupportedValue?.error, MANAGED_WORKTREE_UNSUPPORTED_DEVICE_ERROR);
      assert.equal(unsupportedValue?.entries, null);
    } finally {
      await act(async () => {
        secondRoot.unmount();
      });
    }
  } finally {
    env.restore();
  }
});

test("worktree 行按权限显示删除入口并回显结构化拒绝原因", async () => {
  const env = createDomEnvironment();
  try {
    const container = env.dom.window.document.getElementById("root") as HTMLElement;
    const root = createRoot(container);
    const openActions: WorktreeOpenActions = {
      editor: null,
      canReveal: false,
      toTaskTarget: (task) => ({ workspacePath: task.workspacePath, taskId: task.taskId }),
    };
    const renderRow = async (
      entry: ManagedWorktreeInventoryEntry,
      options: {
        rowError?: { code: "worktree-in-use"; detail: string };
        onDelete?: () => void;
      } = {},
    ) => {
      await act(async () => {
        root.render(
          wrapProviders(
            {} as IServiceAccessor,
            createElement(WorktreeInventoryRow, {
              entry,
              usage: null,
              measured: true,
              removingLocally: false,
              ...(options.rowError ? { rowError: options.rowError } : {}),
              openActions,
              onDelete: options.onDelete ?? (() => undefined),
              onPrune: async () => undefined,
            }),
          ),
        );
      });
    };
    try {
      let deleted = 0;
      await renderRow(makeEntry({ path: "/wt/creating", creating: true }), {
        onDelete: () => {
          deleted += 1;
        },
      });
      assert.equal(container.querySelector('[data-testid="managed-worktree-delete"]'), null);
      assert.match(container.textContent ?? "", /创建中/u);

      const task = {
        taskId: "task-1",
        workspacePath: "/srv/repo",
        title: "任务",
        archived: false,
        createdAt: 1,
      };
      await renderRow(
        makeEntry({
          path: "/wt/dirty-blocked",
          dirty: true,
          tasks: [task],
          supportsConfirmedTaskRemoval: false,
        }),
        {
          onDelete: () => {
            deleted += 1;
          },
        },
      );
      const blocked = container.querySelector(
        '[data-testid="managed-worktree-delete"]',
      ) as HTMLButtonElement | null;
      assert.ok(blocked);
      assert.equal(blocked.getAttribute("aria-disabled"), "true");
      await act(async () => {
        blocked.click();
      });
      assert.equal(deleted, 0);

      await renderRow(
        makeEntry({
          path: "/wt/dirty-allowed",
          dirty: true,
          tasks: [task],
          supportsConfirmedTaskRemoval: true,
        }),
        {
          onDelete: () => {
            deleted += 1;
          },
        },
      );
      const allowed = container.querySelector(
        '[data-testid="managed-worktree-delete"]',
      ) as HTMLButtonElement | null;
      assert.ok(allowed);
      assert.equal(allowed.getAttribute("aria-disabled"), null);
      await act(async () => {
        allowed.click();
      });
      assert.equal(deleted, 1);

      await renderRow(
        makeEntry({ path: "/wt/source-missing", state: "source-missing", tasks: [task] }),
      );
      const sourceMissingBlocked = container.querySelector(
        '[data-testid="managed-worktree-delete"]',
      ) as HTMLButtonElement | null;
      assert.equal(sourceMissingBlocked?.getAttribute("aria-disabled"), "true");

      await renderRow(makeEntry({ path: "/wt/busy" }), {
        rowError: { code: "worktree-in-use", detail: "running" },
      });
      assert.equal(
        container
          .querySelector('[data-testid="managed-worktree-row"]')
          ?.getAttribute("data-busy-rejection"),
        "true",
      );
      assert.match(container.textContent ?? "", /有任务正在运行/u);

      await renderRow(
        makeEntry({
          path: "/wt/remove-failed",
          removal: {
            status: "failed",
            error: { code: "worktree-in-use", detail: "tasks" },
          },
        }),
      );
      assert.match(container.textContent ?? "", /有任务正在使用这个 worktree/u);
    } finally {
      await act(async () => {
        root.unmount();
      });
    }
  } finally {
    env.restore();
  }
});

test("设置页 Worktrees 对无 inventory 的远端设备显示不支持，不回落本机 inventory", async () => {
  const env = createDomEnvironment();
  const sessionId = "worktree-settings-unsupported-session";
  try {
    const localInventory = makeInventoryService({
      list: async () => [makeEntry({ path: "/wt/local" })],
    });
    const services = {
      managedWorktreeInventoryService: localInventory.service,
    } as unknown as IServiceAccessor;
    const identity = buildRemoteWorkspaceIdentity("/srv/app", SSH_TARGET);
    registerRemoteWorkspaceSession({
      sessionId,
      target: SSH_TARGET,
      services: {} as IServiceAccessor,
    });
    const container = env.dom.window.document.getElementById("root") as HTMLElement;
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(
          wrapProviders(
            services,
            createElement(WorktreesSettingsSection, {
              workspaceIdentity: identity,
              workspacePath: "/srv/app",
            }),
          ),
        );
      });
      await act(async () => {
        await flushTasks();
      });
      assert.ok(container.querySelector('[data-testid="worktrees-device-unsupported"]'));
      assert.match(container.textContent ?? "", /版本不支持管理 worktree/u);
      assert.equal(localInventory.listenerCount(), 0);
      assert.deepEqual(localInventory.measureCalls, []);
    } finally {
      await act(async () => {
        root.unmount();
      });
      unregisterRemoteWorkspaceSession(sessionId);
      useRemoteWorkspaceSessionStore.setState({ sessionsById: {} });
    }
  } finally {
    env.restore();
  }
});

test("残留 worktree 与源仓库缺失的删除确认始终按强制删除提交", () => {
  assert.equal(shouldConfirmWorktreeRemovalForce({ dirty: true, state: "ok" }), true);
  assert.equal(shouldConfirmWorktreeRemovalForce({ dirty: false, state: "ok" }), false);
  assert.equal(shouldConfirmWorktreeRemovalForce({ dirty: null, state: "missing" }), false);
  assert.equal(shouldConfirmWorktreeRemovalForce({ dirty: null, state: "source-missing" }), true);
  assert.equal(shouldConfirmWorktreeRemovalForce({ dirty: null, state: "removal-leftover" }), true);
});
