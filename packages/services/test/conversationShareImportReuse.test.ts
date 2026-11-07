import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import type { ConversationShareHttpClient } from "../src/conversation-share/conversationShareHttpClient.js";
import { ConversationShareService } from "../src/conversation-share/conversationShareService.js";
import type { ServiceLogger } from "../src/logger/serviceLogger.js";

type ServiceOptions = ConstructorParameters<typeof ConversationShareService>[0];

const SILENT_LOGGER: ServiceLogger = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

function createContinuation(shareCode: string) {
  return {
    share: { share_id: `share-${shareCode}`, title: `分享 ${shareCode}` },
    rows: [],
    rawRows: [],
    artifacts: [],
    unsupportedRowCount: 0,
    integrity: { projection_sha256: "p".repeat(64), artifact_set_sha256: "a".repeat(64) },
  };
}

interface Harness {
  root: string;
  createService: () => ConversationShareService;
  counters: { getContinuation: number; createSession: number };
}

async function createHarness(t: TestContext): Promise<Harness> {
  const root = await mkdtemp(join(tmpdir(), "tcode-share-reuse-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const counters = { getContinuation: 0, createSession: 0 };
  const client = {
    async getContinuation(shareCode: string) {
      counters.getContinuation += 1;
      return createContinuation(shareCode);
    },
  } as unknown as ConversationShareHttpClient;
  const tcodeSessionService = {
    async createSession(input: { sessionId: string }) {
      counters.createSession += 1;
      return { session: { sessionId: input.sessionId } };
    },
    async listSessions() {
      return [];
    },
  } as unknown as NonNullable<ServiceOptions["tcodeSessionService"]>;
  const createService = () =>
    new ConversationShareService({
      tcodeAgentService: {} as ServiceOptions["tcodeAgentService"],
      client,
      artifactSource: {} as ServiceOptions["artifactSource"],
      tcodeSessionService,
      conversationWorkspaceRoot: join(root, "conversations"),
      shareWebUrl: "http://hub.test/cn/share",
      logger: SILENT_LOGGER,
    });
  return { root, createService, counters };
}

test("无 target 导入后，以默认会话目录为 target 再次导入命中去重", async (t) => {
  const { root, createService, counters } = await createHarness(t);
  const service = createService();
  const first = await service.importShare({ shareCode: "code1", clientRequestId: "r1" }, "op-1");
  assert.equal(first.reused, false);

  const second = await service.importShare(
    { shareCode: "code1", clientRequestId: "r2", targetWorkspacePath: first.workspacePath },
    "op-2",
  );

  assert.equal(second.reused, true);
  assert.equal(second.sessionId, first.sessionId);
  assert.equal(second.workspacePath, join(root, "conversations"));
  assert.deepEqual(counters, { getContinuation: 1, createSession: 1 });
});

test("导入在 .tcode-share 内写入忽略文件，会话快照不进入工作区的 Git 状态", async (t) => {
  const { root, createService } = await createHarness(t);
  const workspace = join(root, "project");
  await mkdir(workspace);

  await createService().importShare(
    { shareCode: "code1", clientRequestId: "r1", targetWorkspacePath: workspace },
    "op-1",
  );

  assert.equal(await readFile(join(workspace, ".tcode-share", ".gitignore"), "utf8"), "*\n");
});

test("旧版本导入留下的 .tcode-share 目录，下一次导入补写忽略文件，已有内容不覆盖", async (t) => {
  const { root, createService } = await createHarness(t);
  const legacyWorkspace = join(root, "legacy");
  const customWorkspace = join(root, "custom");
  await mkdir(join(legacyWorkspace, ".tcode-share"), { recursive: true });
  await mkdir(join(customWorkspace, ".tcode-share"), { recursive: true });
  await writeFile(
    join(customWorkspace, ".tcode-share", ".gitignore"),
    "# 用户自己的规则\n",
    "utf8",
  );

  await createService().importShare(
    { shareCode: "code1", clientRequestId: "r1", targetWorkspacePath: legacyWorkspace },
    "op-1",
  );
  await createService().importShare(
    { shareCode: "code2", clientRequestId: "r2", targetWorkspacePath: customWorkspace },
    "op-2",
  );

  assert.equal(await readFile(join(legacyWorkspace, ".tcode-share", ".gitignore"), "utf8"), "*\n");
  assert.equal(
    await readFile(join(customWorkspace, ".tcode-share", ".gitignore"), "utf8"),
    "# 用户自己的规则\n",
  );
});

test("远程目标导入落到默认会话目录后，以默认会话目录为 target 再次导入命中去重", async (t) => {
  const { createService, counters } = await createHarness(t);
  const service = createService();
  const first = await service.importShare(
    {
      shareCode: "code1",
      clientRequestId: "r1",
      targetWorkspacePath: "/remote/project",
      targetWorkspaceIdentity: "ssh://build-host/project",
      targetWorkspaceKind: "remote",
    },
    "op-1",
  );
  assert.equal(first.fallbackReason, "remote_workspace");

  const second = await service.importShare(
    { shareCode: "code1", clientRequestId: "r2", targetWorkspacePath: first.workspacePath },
    "op-2",
  );

  assert.equal(second.reused, true);
  assert.equal(second.sessionId, first.sessionId);
  assert.deepEqual(counters, { getContinuation: 1, createSession: 1 });
});

test("并发的无 target 导入与默认会话目录 target 导入只执行一次", async (t) => {
  const { root, createService, counters } = await createHarness(t);
  const service = createService();

  const [withoutTarget, withDefaultTarget] = await Promise.all([
    service.importShare({ shareCode: "code1", clientRequestId: "r1" }, "op-1"),
    service.importShare(
      {
        shareCode: "code1",
        clientRequestId: "r2",
        targetWorkspacePath: join(root, "conversations"),
      },
      "op-2",
    ),
  ]);

  assert.equal(withDefaultTarget.sessionId, withoutTarget.sessionId);
  assert.deepEqual(counters, { getContinuation: 1, createSession: 1 });
});

test("服务重建后从持久化索引恢复，以默认会话目录为 target 导入命中去重", async (t) => {
  const { root, createService, counters } = await createHarness(t);
  const first = await createService().importShare(
    { shareCode: "code1", clientRequestId: "r1" },
    "op-1",
  );

  const restarted = await createService().importShare(
    {
      shareCode: "code1",
      clientRequestId: "r2",
      targetWorkspacePath: join(root, "conversations"),
    },
    "op-2",
  );

  assert.equal(restarted.reused, true);
  assert.equal(restarted.sessionId, first.sessionId);
  assert.deepEqual(counters, { getContinuation: 1, createSession: 1 });
});

test("持久化索引按记录里的落点重建去重键，与复合键中的工作区段无关", async (t) => {
  const { root, createService, counters } = await createHarness(t);
  const conversationRoot = join(root, "conversations");
  await mkdir(conversationRoot);
  await writeFile(
    join(conversationRoot, ".tcode-share-imports.json"),
    JSON.stringify({
      "code1\u0000__default_conversation_workspace__\u0000old-request": {
        workspacePath: conversationRoot,
        sessionId: "share-import-existing",
        contextId: "shared-context-existing",
        shareUrl: "http://hub.test/cn/share/code1",
        title: "已导入的分享",
        reused: false,
      },
    }),
    "utf8",
  );

  const result = await createService().importShare(
    { shareCode: "code1", clientRequestId: "r1", targetWorkspacePath: conversationRoot },
    "op-1",
  );

  assert.equal(result.reused, true);
  assert.equal(result.sessionId, "share-import-existing");
  assert.deepEqual(counters, { getContinuation: 0, createSession: 0 });
});

test("同一分享导入到不同本地 workspace 时各自独立创建会话", async (t) => {
  const { root, createService, counters } = await createHarness(t);
  const workspaceA = join(root, "workspace-a");
  const workspaceB = join(root, "workspace-b");
  await Promise.all([mkdir(workspaceA), mkdir(workspaceB)]);
  const service = createService();

  const first = await service.importShare(
    { shareCode: "code1", clientRequestId: "r1", targetWorkspacePath: workspaceA },
    "op-1",
  );
  const second = await service.importShare(
    { shareCode: "code1", clientRequestId: "r2", targetWorkspacePath: workspaceB },
    "op-2",
  );
  const repeated = await service.importShare(
    { shareCode: "code1", clientRequestId: "r3", targetWorkspacePath: workspaceA },
    "op-3",
  );

  assert.equal(first.workspacePath, workspaceA);
  assert.equal(second.workspacePath, workspaceB);
  assert.notEqual(first.sessionId, second.sessionId);
  assert.equal(repeated.reused, true);
  assert.equal(repeated.sessionId, first.sessionId);
  assert.deepEqual(counters, { getContinuation: 2, createSession: 2 });
});
