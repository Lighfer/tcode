import assert from "node:assert/strict";
import test from "node:test";
import { createTabStore, isWorkspaceTab, type WorkspaceTabState } from "../src/store/tabStore.js";

const legacyIdentity = "remote:wsl:Debian:/root/demo";
const canonicalIdentity = "remote:wsl:Debian:root:/root/demo";

function findWorkspaceTab(
  tabs: ReturnType<ReturnType<typeof createTabStore>["getState"]>["tabs"],
  tabId: string,
): WorkspaceTabState {
  const tab = tabs.find((candidate) => candidate.id === tabId);
  assert.ok(tab && isWorkspaceTab(tab), `未找到工作区标签 ${tabId}`);
  return tab;
}

test("换身份后标签 ID、排序与路径不变，随后按规范身份复用同一个标签", () => {
  const store = createTabStore(null);
  const otherTabId = store.getState().addTab("C:\\Projects\\local");
  const legacyTabId = store.getState().addTab("/root/demo", {
    workspaceIdentity: legacyIdentity,
    remoteTarget: { kind: "wsl", distro: "Debian" },
  });
  const orderBefore = store.getState().tabs.map((tab) => tab.id);

  store.getState().rebindWorkspaceTabIdentity(legacyTabId, canonicalIdentity);

  const state = store.getState();
  assert.deepEqual(
    state.tabs.map((tab) => tab.id),
    orderBefore,
  );
  const rebound = findWorkspaceTab(state.tabs, legacyTabId);
  assert.equal(rebound.workspaceIdentity, canonicalIdentity);
  assert.equal(rebound.workspacePath, "/root/demo");
  assert.equal(findWorkspaceTab(state.tabs, otherTabId).workspaceIdentity, undefined);

  // 迁移后按规范身份添加不会再生成第二个标签。
  const reusedTabId = state.addTab("/root/demo", {
    workspaceIdentity: canonicalIdentity,
    remoteSessionId: "session-1",
    remoteTarget: { kind: "wsl", distro: "Debian", user: "root" },
  });
  assert.equal(reusedTabId, legacyTabId);
  assert.equal(store.getState().tabs.length, 2);
  const merged = findWorkspaceTab(store.getState().tabs, legacyTabId);
  assert.equal(merged.remoteSessionId, "session-1");
  assert.deepEqual(merged.remoteTarget, { kind: "wsl", distro: "Debian", user: "root" });
});

test("被换身份的标签处于激活状态时，当前身份同步更新", () => {
  const store = createTabStore(null);
  const tabId = store.getState().addTab("/root/demo", { workspaceIdentity: legacyIdentity });
  assert.equal(store.getState().activeWorkspaceIdentity, legacyIdentity);

  store.getState().rebindWorkspaceTabIdentity(tabId, canonicalIdentity);

  assert.equal(store.getState().activeTabId, tabId);
  assert.equal(store.getState().activeWorkspaceIdentity, canonicalIdentity);
});

test("当前身份停留在旧身份而激活的是其它标签时也同步更新，无关身份不受影响", () => {
  const store = createTabStore(null);
  const legacyTabId = store.getState().addTab("/root/demo", { workspaceIdentity: legacyIdentity });
  store.getState().openSettingsTab();
  assert.equal(store.getState().activeWorkspaceIdentity, legacyIdentity);

  store.getState().rebindWorkspaceTabIdentity(legacyTabId, canonicalIdentity);
  assert.equal(store.getState().activeWorkspaceIdentity, canonicalIdentity);

  const unrelatedTabId = store.getState().addTab("/srv/app", {
    workspaceIdentity: "remote:docker:dev-box:/srv/app",
  });
  store.getState().rebindWorkspaceTabIdentity(legacyTabId, "remote:wsl:Debian:root:/root/other");
  assert.equal(store.getState().activeTabId, unrelatedTabId);
  assert.equal(store.getState().activeWorkspaceIdentity, "remote:docker:dev-box:/srv/app");
});

test("标签不存在或身份相同时保持状态引用不变", () => {
  const store = createTabStore(null);
  const tabId = store.getState().addTab("/root/demo", { workspaceIdentity: canonicalIdentity });
  const before = store.getState();

  store.getState().rebindWorkspaceTabIdentity("不存在的标签", canonicalIdentity);
  store.getState().rebindWorkspaceTabIdentity(tabId, canonicalIdentity);

  assert.equal(store.getState(), before);
});
