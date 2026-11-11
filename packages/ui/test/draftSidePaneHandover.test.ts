import assert from "node:assert/strict";
import test from "node:test";
import {
  promoteDraftOwnedSidePaneTabs,
  resolveDraftSidePaneHandover,
} from "../src/lib/draftSidePaneHandover.js";
import {
  applyBrowserTabResidencyEvent,
  getVisibleSidePaneTabs,
  openBrowserSidePane,
  resolveBrowserTabMainScopeSessionId,
  resolveSidePaneScopeState,
  stampSidePaneTabsOwnership,
  toggleBrowserSidePane,
  type BrowserSidePaneTab,
  type BrowserUseSidePaneTab,
  type WorkspaceSidePaneState,
  type WorkspaceSidePaneTab,
} from "../src/lib/workspaceSidePane.js";
import type { PluginUiSidePaneTab } from "../src/plugin-ui/contract.js";
import { useTCodeSessionStore } from "../src/store/tcodeSessionStore.js";

const WORKSPACE_KEY = "C:/Projects/demo";
const OTHER_WORKSPACE_KEY = "C:/Projects/other";
const PROJECT_DRAFT_OWNER = "__project_draft__:project-1";
const SESSION_ID = "session-S1";
const OLD_SESSION_ID = "session-S0";

function scopeOf(ownerTaskId: string | null) {
  return { workspaceKey: WORKSPACE_KEY, ownerTaskId };
}

function visibleTabs(state: WorkspaceSidePaneState | null, ownerTaskId: string | null) {
  return getVisibleSidePaneTabs(state?.tabs ?? [], scopeOf(ownerTaskId));
}

/** 与 useAppPanels.handleToggleBrowser 一致：先 toggle，再按当前归属统一盖章。 */
function openBrowserInOwner(
  current: WorkspaceSidePaneState | null,
  ownerTaskId: string | null,
): WorkspaceSidePaneState {
  const next = stampSidePaneTabsOwnership(toggleBrowserSidePane(current, ownerTaskId, null), {
    ownerTaskId,
    workspaceKey: WORKSPACE_KEY,
    remoteSessionId: null,
  });
  assert.ok(next, "打开浏览器后面板状态不应为空");
  return next;
}

function terminalTab(
  id: string,
  ownerTaskId: string | null,
  workspaceKey = WORKSPACE_KEY,
): WorkspaceSidePaneTab {
  return { id, type: "terminal", ownerTaskId, workspaceKey, openedAt: 1, title: "终端" };
}

function onlyTab(state: WorkspaceSidePaneState | null): WorkspaceSidePaneTab {
  assert.equal(state?.tabs.length, 1);
  return state!.tabs[0]!;
}

test("主进程 scope：草稿标签取 unscoped，会话标签取会话 id，交接后沿用冻结值", () => {
  assert.equal(resolveBrowserTabMainScopeSessionId({ ownerTaskId: null }), "unscoped");
  assert.equal(resolveBrowserTabMainScopeSessionId({}), "unscoped");
  assert.equal(resolveBrowserTabMainScopeSessionId({ ownerTaskId: SESSION_ID }), SESSION_ID);
  assert.equal(
    resolveBrowserTabMainScopeSessionId({
      ownerTaskId: SESSION_ID,
      mainScopeSessionId: "unscoped",
    }),
    "unscoped",
  );
  assert.equal(
    resolveBrowserTabMainScopeSessionId({
      ownerTaskId: SESSION_ID,
      mainScopeSessionId: PROJECT_DRAFT_OWNER,
    }),
    PROJECT_DRAFT_OWNER,
  );
});

test("草稿归属判断：无项目草稿、项目草稿为草稿，会话 id 与仅有前缀的值不是", () => {
  const handoverSessionIdFrom = (previousOwnerId: string | null) =>
    resolveDraftSidePaneHandover({
      previousOwnerId,
      nextOwnerId: SESSION_ID,
      registeredSessionId: SESSION_ID,
    }).handoverSessionId;

  assert.equal(handoverSessionIdFrom(null), SESSION_ID);
  assert.equal(handoverSessionIdFrom(PROJECT_DRAFT_OWNER), SESSION_ID);
  assert.equal(handoverSessionIdFrom(OLD_SESSION_ID), null);
  assert.equal(handoverSessionIdFrom("__project_draft__:"), null);
});

test("无项目草稿里打开的浏览器标签交给新会话：新会话可见，下一个草稿为空，活动标签不变", () => {
  const draftState = openBrowserInOwner(null, null);
  const browserTabId = draftState.activeTabId;
  assert.equal(visibleTabs(draftState, null).length, 1);

  const result = promoteDraftOwnedSidePaneTabs(draftState, {
    workspaceKey: WORKSPACE_KEY,
    draftOwnerId: null,
    sessionId: SESSION_ID,
  });

  assert.deepEqual(result.handedOverTabIds, [browserTabId]);
  const next = result.sidePaneState;
  assert.ok(next);
  assert.equal(next.activeTabId, browserTabId);
  const tab = onlyTab(next) as BrowserSidePaneTab;
  assert.equal(tab.id, browserTabId);
  assert.equal(tab.ownerTaskId, SESSION_ID);
  assert.equal(tab.mainScopeSessionId, "unscoped");
  assert.equal(visibleTabs(next, SESSION_ID).length, 1);
  assert.equal(visibleTabs(next, null).length, 0);
});

test("项目草稿里打开的浏览器标签交给新会话：冻结值是项目草稿归属，其他草稿看不到", () => {
  const draftState = openBrowserInOwner(null, PROJECT_DRAFT_OWNER);

  const result = promoteDraftOwnedSidePaneTabs(draftState, {
    workspaceKey: WORKSPACE_KEY,
    draftOwnerId: PROJECT_DRAFT_OWNER,
    sessionId: SESSION_ID,
  });

  const next = result.sidePaneState;
  const tab = onlyTab(next) as BrowserSidePaneTab;
  assert.equal(tab.ownerTaskId, SESSION_ID);
  assert.equal(tab.mainScopeSessionId, PROJECT_DRAFT_OWNER);
  assert.equal(visibleTabs(next, SESSION_ID).length, 1);
  assert.equal(visibleTabs(next, PROJECT_DRAFT_OWNER).length, 0);
  assert.equal(visibleTabs(next, null).length, 0);
});

test("交接后按新会话同步面板：展开偏好保持展开、收起偏好保持收起，活动标签不丢", () => {
  const draftState = openBrowserInOwner(null, null);
  const browserTabId = draftState.activeTabId;

  // 对照：不交接时，首发后的归属同步找不到可见标签，面板被强制收起，活动标签被清空。
  const withoutHandover = resolveSidePaneScopeState(
    draftState,
    scopeOf(SESSION_ID),
    undefined,
    false,
  );
  assert.equal(withoutHandover.isSidePaneCollapsed, true);
  assert.equal(withoutHandover.sidePaneState?.activeTabId, "");

  const handed = promoteDraftOwnedSidePaneTabs(draftState, {
    workspaceKey: WORKSPACE_KEY,
    draftOwnerId: null,
    sessionId: SESSION_ID,
  }).sidePaneState;

  const expanded = resolveSidePaneScopeState(handed, scopeOf(SESSION_ID), undefined, false);
  assert.equal(expanded.isSidePaneCollapsed, false);
  assert.equal(expanded.sidePaneState?.activeTabId, browserTabId);

  const collapsed = resolveSidePaneScopeState(handed, scopeOf(SESSION_ID), undefined, true);
  assert.equal(collapsed.isSidePaneCollapsed, true);
  assert.equal(collapsed.sidePaneState?.activeTabId, browserTabId);
});

test("只交接草稿归属的标签：其他会话、工作区级、Agent 浏览器、插件面板与其他工作区的标签原样保留", () => {
  const draftBrowser = openBrowserInOwner(null, null).tabs[0]!;
  const sessionTerminal = terminalTab("terminal:old", OLD_SESSION_ID);
  const otherWorkspaceDraftTab = terminalTab("terminal:other-workspace", null, OTHER_WORKSPACE_KEY);
  const gitTab: WorkspaceSidePaneTab = { id: "git", type: "git", workspaceKey: WORKSPACE_KEY };
  const agentBrowser: BrowserUseSidePaneTab = {
    id: "browser-use:agent-1",
    type: "browser-use",
    ownerTaskId: OLD_SESSION_ID,
    workspaceKey: WORKSPACE_KEY,
    sessionId: OLD_SESSION_ID,
    tabId: "agent-1",
  };
  const pluginTab: PluginUiSidePaneTab = {
    id: "plugin-ui:preview",
    type: "plugin-ui",
    workspaceKey: WORKSPACE_KEY,
    parentSessionId: SESSION_ID,
    pluginId: "demo-plugin",
    resourceUri: "ui://demo/preview",
    title: "预览",
    workspacePath: WORKSPACE_KEY,
  };
  const state: WorkspaceSidePaneState = {
    tabs: [sessionTerminal, draftBrowser, otherWorkspaceDraftTab, gitTab, agentBrowser, pluginTab],
    activeTabId: draftBrowser.id,
  };

  const result = promoteDraftOwnedSidePaneTabs(state, {
    workspaceKey: WORKSPACE_KEY,
    draftOwnerId: null,
    sessionId: SESSION_ID,
  });

  assert.deepEqual(result.handedOverTabIds, [draftBrowser.id]);
  const next = result.sidePaneState;
  assert.ok(next);
  assert.equal(next.tabs.length, state.tabs.length);
  for (const unchanged of [
    sessionTerminal,
    otherWorkspaceDraftTab,
    gitTab,
    agentBrowser,
    pluginTab,
  ]) {
    const index = state.tabs.indexOf(unchanged);
    assert.equal(next.tabs[index], unchanged, `标签 ${unchanged.id} 不应被改写`);
  }
  assert.equal((next.tabs[1] as BrowserSidePaneTab).ownerTaskId, SESSION_ID);
});

test("非浏览器标签交接只改归属，不写主进程 scope", () => {
  const state: WorkspaceSidePaneState = {
    tabs: [terminalTab("terminal:draft", null)],
    activeTabId: "terminal:draft",
  };

  const result = promoteDraftOwnedSidePaneTabs(state, {
    workspaceKey: WORKSPACE_KEY,
    draftOwnerId: null,
    sessionId: SESSION_ID,
  });

  const tab = onlyTab(result.sidePaneState);
  assert.equal((tab as { ownerTaskId?: string | null }).ownerTaskId, SESSION_ID);
  assert.equal(Object.hasOwn(tab, "mainScopeSessionId"), false);
  assert.deepEqual(result.handedOverTabIds, ["terminal:draft"]);
});

test("草稿里同时打开浏览器和终端：两个标签一起交接，活动标签不变", () => {
  const withBrowser = openBrowserInOwner(null, null);
  const browserTabId = withBrowser.activeTabId;
  const state: WorkspaceSidePaneState = {
    tabs: [...withBrowser.tabs, terminalTab("terminal:draft", null)],
    activeTabId: browserTabId,
  };

  const result = promoteDraftOwnedSidePaneTabs(state, {
    workspaceKey: WORKSPACE_KEY,
    draftOwnerId: null,
    sessionId: SESSION_ID,
  });

  assert.deepEqual(result.handedOverTabIds, [browserTabId, "terminal:draft"]);
  assert.equal(result.sidePaneState?.activeTabId, browserTabId);
  assert.equal(visibleTabs(result.sidePaneState, SESSION_ID).length, 2);
  assert.equal(visibleTabs(result.sidePaneState, null).length, 0);
});

test("没有草稿归属的标签时原样返回同一份状态，空状态保持为空", () => {
  const state: WorkspaceSidePaneState = {
    tabs: [terminalTab("terminal:old", OLD_SESSION_ID)],
    activeTabId: "terminal:old",
  };

  const unchanged = promoteDraftOwnedSidePaneTabs(state, {
    workspaceKey: WORKSPACE_KEY,
    draftOwnerId: null,
    sessionId: SESSION_ID,
  });
  assert.equal(unchanged.sidePaneState, state);
  assert.deepEqual(unchanged.handedOverTabIds, []);

  const empty = promoteDraftOwnedSidePaneTabs(null, {
    workspaceKey: WORKSPACE_KEY,
    draftOwnerId: null,
    sessionId: SESSION_ID,
  });
  assert.equal(empty.sidePaneState, null);
  assert.deepEqual(empty.handedOverTabIds, []);
});

test("只交接变化前的草稿归属：另一个项目草稿里的标签不被带走", () => {
  const otherProjectDraftTab = terminalTab("terminal:other-project", "__project_draft__:project-2");
  const state: WorkspaceSidePaneState = {
    tabs: [otherProjectDraftTab, ...openBrowserInOwner(null, PROJECT_DRAFT_OWNER).tabs],
    activeTabId: otherProjectDraftTab.id,
  };

  const result = promoteDraftOwnedSidePaneTabs(state, {
    workspaceKey: WORKSPACE_KEY,
    draftOwnerId: PROJECT_DRAFT_OWNER,
    sessionId: SESSION_ID,
  });

  assert.equal(result.handedOverTabIds.length, 1);
  assert.equal(result.sidePaneState?.tabs[0], otherProjectDraftTab);
});

test("交接后的浏览器标签只响应主进程冻结 scope 的挂起事件", () => {
  // 主进程事件带 workspaceKey，只有创建时就写入 workspaceKey 的标签（链接、popup 路径）才会命中。
  const draftState = openBrowserSidePane(null, { ownerTaskId: null, workspaceKey: WORKSPACE_KEY });
  const browserTabId = draftState.activeTabId;
  const handed = promoteDraftOwnedSidePaneTabs(draftState, {
    workspaceKey: WORKSPACE_KEY,
    draftOwnerId: null,
    sessionId: SESSION_ID,
  }).sidePaneState;

  // 主进程按登记时的 scope（unscoped）广播事件，交接后的标签必须仍然命中。
  const matched = applyBrowserTabResidencyEvent(handed, {
    tabId: browserTabId,
    workspaceKey: WORKSPACE_KEY,
    sessionId: "unscoped",
    generation: 1,
    residency: "suspended",
  });
  assert.notEqual(matched, handed);
  assert.equal((onlyTab(matched) as BrowserSidePaneTab).residency, "suspended");

  // 用新会话 id 伪造的事件不是主进程登记过的 scope，不能命中。
  const mismatched = applyBrowserTabResidencyEvent(handed, {
    tabId: browserTabId,
    workspaceKey: WORKSPACE_KEY,
    sessionId: SESSION_ID,
    generation: 1,
    residency: "suspended",
  });
  assert.equal(mismatched, handed);
});

test("交接决策：草稿首发提升后归属变为登记的会话，才交接并清除登记", () => {
  assert.deepEqual(
    resolveDraftSidePaneHandover({
      previousOwnerId: null,
      nextOwnerId: SESSION_ID,
      registeredSessionId: SESSION_ID,
    }),
    { handoverSessionId: SESSION_ID, consumeRegistration: true },
  );
  assert.deepEqual(
    resolveDraftSidePaneHandover({
      previousOwnerId: PROJECT_DRAFT_OWNER,
      nextOwnerId: SESSION_ID,
      registeredSessionId: SESSION_ID,
    }),
    { handoverSessionId: SESSION_ID, consumeRegistration: true },
  );
});

test("交接决策：归属变成别的会话、或变化前不是草稿，只清除登记不交接", () => {
  assert.deepEqual(
    resolveDraftSidePaneHandover({
      previousOwnerId: null,
      nextOwnerId: "session-S2",
      registeredSessionId: SESSION_ID,
    }),
    { handoverSessionId: null, consumeRegistration: true },
  );
  assert.deepEqual(
    resolveDraftSidePaneHandover({
      previousOwnerId: OLD_SESSION_ID,
      nextOwnerId: SESSION_ID,
      registeredSessionId: SESSION_ID,
    }),
    { handoverSessionId: null, consumeRegistration: true },
  );
  assert.deepEqual(
    resolveDraftSidePaneHandover({
      previousOwnerId: PROJECT_DRAFT_OWNER,
      nextOwnerId: null,
      registeredSessionId: SESSION_ID,
    }),
    { handoverSessionId: null, consumeRegistration: true },
  );
});

test("交接决策：没有登记、或归属没有变化时什么也不做，登记保留到下一次变化", () => {
  assert.deepEqual(
    resolveDraftSidePaneHandover({
      previousOwnerId: null,
      nextOwnerId: SESSION_ID,
      registeredSessionId: null,
    }),
    { handoverSessionId: null, consumeRegistration: false },
  );
  assert.deepEqual(
    resolveDraftSidePaneHandover({
      previousOwnerId: null,
      nextOwnerId: null,
      registeredSessionId: SESSION_ID,
    }),
    { handoverSessionId: null, consumeRegistration: false },
  );
});

test("工作区 Store：登记只落在目标工作区，清除和进入新草稿都会让登记失效", () => {
  const workspaceA = "C:\\handover-store\\workspace-a";
  const workspaceB = "C:\\handover-store\\workspace-b";
  const store = useTCodeSessionStore.getState();
  const registeredOf = (workspacePath: string) =>
    useTCodeSessionStore.getState().getWorkspaceState(workspacePath).draftSidePaneHandoverSessionId;

  assert.equal(registeredOf(workspaceA), null);

  store.markDraftSidePaneHandover(workspaceA, SESSION_ID);
  assert.equal(registeredOf(workspaceA), SESSION_ID);
  assert.equal(registeredOf(workspaceB), null);

  store.clearDraftSidePaneHandover(workspaceA);
  assert.equal(registeredOf(workspaceA), null);

  // 未消费的登记不能跨草稿存活：用户在归属变化前又进入新草稿时必须失效。
  store.markDraftSidePaneHandover(workspaceA, SESSION_ID);
  store.startDraft(workspaceA);
  assert.equal(registeredOf(workspaceA), null);

  // 重复清除不改变状态引用，避免无谓的订阅通知。
  const before = useTCodeSessionStore.getState().workspaces;
  store.clearDraftSidePaneHandover(workspaceA);
  assert.equal(useTCodeSessionStore.getState().workspaces, before);
});
