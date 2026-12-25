import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { resolveConversationSubmission } from "@tcode/shared/tcode-protocol-v4";
import {
  ACCEPTED_INPUT_PROJECTION_GRACE_MS,
  ConversationProjectionStore,
  requiresAcceptedInputProjection,
} from "../src/v4/conversationProjectionStore.js";

const UI_SRC_DIR = join(dirname(fileURLToPath(import.meta.url)), "../src");
const REPO_ROOT = join(UI_SRC_DIR, "../../..");

async function readSource(path: string): Promise<string> {
  return readFile(path, "utf8");
}

test("编辑提交解析保留 /side、/btw、/goal resume、/compact 的 replacement 类型", () => {
  const sideNames = ["side", "btw"];
  assert.equal(
    resolveConversationSubmission("/side 帮我总结", [], { enabledCommandNames: sideNames }).kind,
    "createSelectionSideSession",
  );
  assert.equal(
    resolveConversationSubmission("/btw 看这里", [], { enabledCommandNames: sideNames }).kind,
    "createSelectionSideSession",
  );
  assert.equal(
    resolveConversationSubmission("/side 帮我总结", [], { enabledCommandNames: [] }).kind,
    "sendText",
  );
  assert.equal(resolveConversationSubmission("/goal resume", []).kind, "resumeGoal");
  assert.equal(resolveConversationSubmission("/compact", []).kind, "compact");
  assert.equal(resolveConversationSubmission("/goal 新目标", []).kind, "sendGoalCommand");
  assert.equal(resolveConversationSubmission("/goal", []).kind, "emptyGoal");
  assert.equal(resolveConversationSubmission("/goal pause", []).kind, "unsupportedGoal");
  assert.equal(
    resolveConversationSubmission("/side 带附件", [{ id: "a" }], {
      enabledCommandNames: sideNames,
    }).kind,
    "sendText",
  );
  assert.equal(
    resolveConversationSubmission("/goal resume", [], { contextAttachmentCount: 1 }).kind,
    "sendText",
  );
});

test("编辑提交与宿主同步的关键接线在源码中保持不变量", async () => {
  const [settingsSource, draftControlSource, sessionPaneSource, agentServiceSource] =
    await Promise.all([
      readSource(join(UI_SRC_DIR, "SettingsPage.tsx")),
      readSource(join(UI_SRC_DIR, "v4/composer/useDraftConfigControl.ts")),
      readSource(join(UI_SRC_DIR, "v4/SessionPane.tsx")),
      readSource(join(REPO_ROOT, "packages/services/src/tcode-agent/tcodeAgentService.ts")),
    ]);

  assert.match(
    settingsSource,
    /platform\.updateDataBaseDir\s*\?\s*platform\.updateDataBaseDir\(dir \|\| undefined\)\s*:\s*services\.settingService\.updateDataBaseDir\(dir \|\| undefined\)/u,
  );
  assert.match(settingsSource, /\[platform, services\.settingService\]/u);

  assert.match(draftControlSource, /const catalogVersion = useTCodeSessionStore\(/u);
  assert.match(draftControlSource, /createCatalogHydrationController</u);
  assert.match(
    draftControlSource,
    /if \(workspaceCatalogHydrationFlights\.hasCurrentFlight\(workspaceKey, catalogVersion\)\)/u,
  );
  assert.match(
    draftControlSource,
    /void workspaceCatalogHydrationFlights\.start\(\{\s*workspaceKey,\s*version: catalogVersion,/u,
  );
  assert.match(
    draftControlSource,
    /\}, \[\s*agentStartupAllowed,\s*catalogVersion,\s*workspaceConfigOptions,\s*workspaceSlashCommands,/u,
    "目录代际、配置项和斜杠命令变化都必须触发重新水合",
  );

  assert.match(
    sessionPaneSource,
    /const intent = resolveConversationSubmission\(newText, attachments, \{/u,
  );
  assert.match(sessionPaneSource, /replacementKind: intent\.kind/u);
  assert.match(sessionPaneSource, /context_refs: options\.sharedContextRefs/u);
  assert.match(sessionPaneSource, /if \(result === "blocked"\) return "blocked";/u);
  assert.match(sessionPaneSource, /result\.result\?\.type === "createSelectionSideSession"/u);
  assert.match(sessionPaneSource, /const editControlAccepted =/u);
  assert.match(
    sessionPaneSource,
    /ack\.result\.replacementKind === "resumeGoal"\s*\|\|\s*ack\.result\.replacementKind === "sendGoalCommand"/u,
    "编辑为 /goal <目标> 后 continuation 不生成可见 user row，必须在 ACK 时按控制型编辑结算",
  );
  assert.match(
    sessionPaneSource,
    /if \(intent\.kind === "createSelectionSideSession"\)\s*\{\s*if \(!selectionSideChatKey \|\| !onOpenSelectionSideChat\) return false;\s*const inherited = resolveSelectionSideInheritedModel\(/u,
    "编辑为 /side 或 /btw 时必须继承父会话生效模型，而不是使用 Composer 草稿模型",
  );
  assert.match(sessionPaneSource, /requiresAcceptedInputProjection\(type\)/u);
  assert.ok(
    (
      sessionPaneSource.match(
        /\.\.\.\(workspaceIdentity\?\.trim\(\) \? \{ workspaceIdentity \} : \{\}\)/gu,
      ) ?? []
    ).length >= 2,
    "远程项目创建与分叉到 worktree 都必须传 workspaceIdentity",
  );

  assert.match(
    agentServiceSource,
    /const client = await getClient\(params\);\s*\/\/ 快照先进入所有者串行入口/u,
  );
  assert.match(agentServiceSource, /buildConversationCommandEnvelope\(params, client\)/u);
  assert.match(agentServiceSource, /const dynamicWorkflowPolicySyncByClient = new WeakMap/u);
  assert.match(agentServiceSource, /await awaitQueuedDynamicWorkflowPolicy\(client\)/u);
  assert.match(
    agentServiceSource,
    /function coldResumeWorkspace\(params: TCodeAgentWorkspaceTarget\): \{[\s\S]*?return params\.remoteSessionId \? \{\} : \{ workspace: buildWorkspaceRef\(params\) \};/u,
  );
  assert.match(
    agentServiceSource,
    /if \(!params\.remoteSessionId\) \{\s*try \{\s*worktreeSessionIds = \(\s*await automationTaskIndexRepo\.listTaskMetas\(\{[\s\S]*?workspaceIdentity: params\.workspaceIdentity\.trim\(\)/u,
  );
});

test("editUserQuery 纳入 accepted 输入投影看护，ACK 后投影静默会触发恢复", async () => {
  assert.equal(requiresAcceptedInputProjection("editUserQuery"), true);
  assert.equal(requiresAcceptedInputProjection("sendText"), true);
  assert.equal(requiresAcceptedInputProjection("editQueueItem"), false);

  let resyncCalls = 0;
  const transport = {
    onAssemblyFault: () => () => {},
    onRuntimeRestart: () => () => {},
    resync: async () => {
      resyncCalls += 1;
      return new Promise(() => {});
    },
    unsubscribe: async () => {},
  };
  const store = new ConversationProjectionStore(
    "v4/conversation/session-edit-watchdog",
    transport as never,
  );
  const internal = store as unknown as { state: Record<string, unknown> };
  internal.state = { ...store.getState(), status: "live", subscriptionId: "sub-edit-1" };
  store.markCommandPending({
    commandId: "cmd-edit-silent-1",
    type: "editUserQuery",
    issuedAt: 1,
  });
  try {
    store.expectAcceptedInputProjection("cmd-edit-silent-1");
    await new Promise((resolve) => setTimeout(resolve, ACCEPTED_INPUT_PROJECTION_GRACE_MS + 250));
    assert.equal(resyncCalls, 1, "投影静默超过宽限期后应发起一次 same-sub recovery");
  } finally {
    await store.close();
  }
});

test("控制型编辑结算会释放 waitForEditPresentation，不依赖不生成的 userInput 行", async () => {
  const transport = {
    onAssemblyFault: () => () => {},
    onRuntimeRestart: () => () => {},
    resync: async () => new Promise(() => {}),
    unsubscribe: async () => {},
  };
  const store = new ConversationProjectionStore(
    "v4/conversation/session-goal-edit-settlement",
    transport as never,
  );
  const internal = store as unknown as { state: Record<string, unknown> };
  internal.state = {
    ...store.getState(),
    status: "live",
    subscriptionId: "sub-edit-goal-1",
    snapshot: {
      sessionId: "session-goal-edit",
      logEpoch: 1,
      rows: { window: [] },
      queue: { items: [] },
      pendingCommands: [],
      control: { lastError: null },
    },
  };
  store.markCommandPending({
    commandId: "cmd-edit-goal-1",
    type: "editUserQuery",
    issuedAt: 1,
  });
  let settled = false;
  try {
    const presentation = store.waitForEditPresentation("cmd-edit-goal-1").then(() => {
      settled = true;
    });
    await Promise.resolve();
    assert.equal(settled, false);
    store.settleCommand("cmd-edit-goal-1");
    await presentation;
    assert.equal(settled, true);
  } finally {
    await store.close();
  }
});
