import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, it } from "node:test";
import { HubMessageConflictError, HubMessageInputError } from "../src/store/hubMessages.js";
import {
  TERMINAL_ONLINE_WINDOW_MS,
  TerminalCredentialError,
  TerminalInputError,
  TerminalOnlineError,
  type TerminalSyncInput,
} from "../src/store/terminals.js";
import { callAdmin, createAdminTestHub } from "./adminFixtures.js";
import type { TestHub } from "./helpers.js";
import { otherCredential, terminalFixture } from "./terminalFixtures.js";
import { usageEvent } from "./usageFixtures.js";

const DAY_MS = 86_400_000;
const MODEL_INSTANCE_ID = "22222222-2222-4222-8222-222222222222";

function publishInput(overrides: Record<string, unknown> = {}) {
  return {
    requestId: randomUUID(),
    title: "维护通知",
    body: "今晚 22 点升级。",
    target: { kind: "all" as const },
    expiresAt: Date.now() + 3_600_000,
    ...overrides,
  };
}

describe("终端登记存储", () => {
  let testHub: TestHub;

  beforeEach(async () => {
    testHub = await createAdminTestHub();
  });

  afterEach(async () => {
    await testHub.dispose();
  });

  it("同步登记终端：首次出现时间不变，最后心跳与元信息随之更新", () => {
    const terminal = terminalFixture(1);
    const first = testHub.hub.terminals.sync(terminal, "10.0.0.5", 1_000);
    assert.equal(first.firstSeenAt, 1_000);
    assert.equal(first.lastSeenAt, 1_000);
    assert.equal(first.ipAddress, "10.0.0.5");

    const second = testHub.hub.terminals.sync(
      { ...terminal, appVersion: "0.0.19", osVersion: "10.0.26100" },
      "::ffff:10.0.0.6",
      5_000,
    );
    assert.equal(second.firstSeenAt, 1_000);
    assert.equal(second.lastSeenAt, 5_000);
    assert.equal(second.appVersion, "0.0.19");
    assert.equal(second.osVersion, "10.0.26100");
    assert.equal(second.ipAddress, "10.0.0.6", "去掉 IPv4 映射前缀");
  });

  it("模型版本缺省时沿用已记录的值，显式给出 null 才清除", () => {
    const terminal = terminalFixture(2);
    const version = { instanceId: MODEL_INSTANCE_ID, revision: 3 };
    testHub.hub.terminals.sync({ ...terminal, modelVersion: version }, null, 1_000);

    const bypass = testHub.hub.terminals.sync(terminal, null, 2_000);
    assert.deepEqual(bypass.modelVersion, version, "用量旁路不确认模型版本");

    const cleared = testHub.hub.terminals.sync({ ...terminal, modelVersion: null }, null, 3_000);
    assert.equal(cleared.modelVersion, null);
  });

  it("没有记录过版本的终端，缺省与显式 null 都得到空版本", () => {
    const terminal = terminalFixture(3);
    assert.equal(testHub.hub.terminals.sync(terminal, null, 1_000).modelVersion, null);
    assert.equal(testHub.hub.terminals.sync(terminal, null, 2_000).modelVersion, null);
  });

  it("在线窗口为 45 秒，含边界", () => {
    testHub.hub.terminals.sync(terminalFixture(4), null, 0);
    assert.equal(testHub.hub.terminals.list(TERMINAL_ONLINE_WINDOW_MS)[0]?.online, true);
    assert.equal(testHub.hub.terminals.list(TERMINAL_ONLINE_WINDOW_MS + 1)[0]?.online, false);
  });

  it("IP 只接受合法地址，不合法时记为空", () => {
    const terminal = terminalFixture(5);
    assert.equal(testHub.hub.terminals.sync(terminal, "not-an-ip", 1_000).ipAddress, null);
    assert.equal(testHub.hub.terminals.sync(terminal, "::1", 2_000).ipAddress, "::1");
    assert.equal(testHub.hub.terminals.sync(terminal, null, 3_000).ipAddress, null);
  });

  it("元信息字段逐项校验，不合法时不写入", () => {
    const base = terminalFixture(6);
    const invalid: Array<[string, unknown]> = [
      ["安装标识含大写字母", { ...base, id: "AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA" }],
      ["安装标识不是 UUID", { ...base, id: "abc" }],
      ["凭据少一位", { ...base, credential: base.credential.slice(1) }],
      ["凭据含非法字符", { ...base, credential: `+${base.credential.slice(1)}` }],
      ["平台不受支持", { ...base, platform: "amiga" }],
      ["系统版本为空", { ...base, osVersion: "" }],
      ["系统版本带前导空格", { ...base, osVersion: " 10" }],
      ["系统版本过长", { ...base, osVersion: "x".repeat(65) }],
      ["系统版本含控制字符", { ...base, osVersion: "10\u0007" }],
      ["架构不是字符串", { ...base, architecture: 64 }],
      ["模型版本实例标识不合法", { ...base, modelVersion: { instanceId: "x", revision: 1 } }],
      [
        "模型版本修订号为负",
        { ...base, modelVersion: { instanceId: MODEL_INSTANCE_ID, revision: -1 } },
      ],
      ["终端元信息是数组", []],
      ["终端元信息为空值", null],
    ];
    for (const [label, input] of invalid) {
      assert.throws(
        () => testHub.hub.terminals.sync(input as TerminalSyncInput, null, 1_000),
        TerminalInputError,
        label,
      );
    }
    assert.deepEqual(testHub.hub.terminals.list(), []);
  });

  it("凭据与首次登记不符时拒绝，原记录不变", () => {
    const terminal = terminalFixture(7);
    testHub.hub.terminals.sync(terminal, "10.0.0.5", 1_000);
    assert.throws(
      () =>
        testHub.hub.terminals.sync(
          { ...terminal, credential: otherCredential(7), appVersion: "9.9.9" },
          "10.0.0.9",
          2_000,
        ),
      TerminalCredentialError,
    );
    const [stored] = testHub.hub.terminals.list();
    assert.equal(stored?.lastSeenAt, 1_000);
    assert.equal(stored?.appVersion, terminal.appVersion);
    assert.equal(stored?.ipAddress, "10.0.0.5");
  });

  it("列表按最后心跳倒序，时刻相同按安装标识升序；标识列表按升序", () => {
    const [a, b, c] = [terminalFixture(8), terminalFixture(9), terminalFixture(10)];
    testHub.hub.terminals.sync(b, null, 2_000);
    testHub.hub.terminals.sync(c, null, 3_000);
    testHub.hub.terminals.sync(a, null, 2_000);
    assert.deepEqual(
      testHub.hub.terminals.list(3_000).map((item) => item.id),
      [c.id, a.id, b.id],
    );
    assert.deepEqual(testHub.hub.terminals.ids(), [a.id, b.id, c.id]);
  });
});

describe("终端删除与清理", () => {
  let testHub: TestHub;
  const recent = terminalFixture(31);
  const inactive = terminalFixture(32);
  const longGone = terminalFixture(33);

  beforeEach(async () => {
    testHub = await createAdminTestHub();
    const now = Date.now();
    for (const terminal of [recent, inactive, longGone]) {
      testHub.hub.usage.ingest(
        {
          terminal,
          events: [usageEvent(1), usageEvent(2), ...(terminal === inactive ? [usageEvent(3)] : [])],
        },
        null,
      );
    }
    testHub.hub.messages.publish(publishInput({ target: { kind: "all" } }));
    // 上报会刷新心跳，这里把三台终端的最后在线时间改成固定的相对时刻。
    const setLastSeen = testHub.hub.db.prepare(
      "UPDATE terminals SET last_seen_at = ? WHERE id = ?",
    );
    setLastSeen.run(now - 1_000, recent.id);
    setLastSeen.run(now - 3 * DAY_MS, inactive.id);
    setLastSeen.run(now - 40 * DAY_MS, longGone.id);
  });

  afterEach(async () => {
    await testHub.dispose();
  });

  const count = (sql: string, ...params: string[]): number =>
    (testHub.hub.db.prepare(sql).get(...params) as { n: number }).n;

  it("预览只统计将删除的数量，不改动任何数据", async () => {
    const summary = await testHub.hub.terminals.removeByIds([inactive.id], true);
    assert.deepEqual({ ...summary }, { terminals: 1, usageRecords: 3, deliveries: 1 });
    assert.equal(testHub.hub.terminals.ids().length, 3);
    assert.equal(count("SELECT COUNT(*) AS n FROM client_usage"), 7);
    assert.equal(count("SELECT COUNT(*) AS n FROM usage_daily"), 3);
  });

  it("删除终端同时删除其用量与送达记录，消息本身与其他终端保留", async () => {
    const summary = await testHub.hub.terminals.removeByIds(
      [inactive.id, longGone.id, inactive.id],
      false,
    );
    assert.deepEqual({ ...summary }, { terminals: 2, usageRecords: 5, deliveries: 2 });
    assert.deepEqual(testHub.hub.terminals.ids(), [recent.id]);
    assert.equal(count("SELECT COUNT(*) AS n FROM client_usage"), 2);
    assert.equal(
      count("SELECT COUNT(*) AS n FROM usage_daily WHERE terminal_id = ?", recent.id),
      1,
      "保留终端的汇总行不受影响",
    );
    assert.equal(count("SELECT COUNT(*) AS n FROM usage_daily"), 1, "被删终端的汇总行一并删除");
    assert.equal(count("SELECT COUNT(*) AS n FROM hub_message_recipients"), 1);
    assert.equal(count("SELECT COUNT(*) AS n FROM hub_messages"), 1);
  });

  it("所选终端含在线终端时整体拒绝，不删除任何数据", async () => {
    await assert.rejects(
      () => testHub.hub.terminals.removeByIds([inactive.id, recent.id], false),
      (error) => error instanceof TerminalOnlineError && error.onlineIds.join() === recent.id,
    );
    assert.equal(testHub.hub.terminals.ids().length, 3);
    assert.equal(count("SELECT COUNT(*) AS n FROM client_usage"), 7);
    assert.equal(count("SELECT COUNT(*) AS n FROM usage_daily"), 3);
  });

  it("不存在的安装标识被跳过", async () => {
    const summary = await testHub.hub.terminals.removeByIds([randomUUID()], false);
    assert.deepEqual({ ...summary }, { terminals: 0, usageRecords: 0, deliveries: 0 });
    assert.equal(testHub.hub.terminals.ids().length, 3);
  });

  it("按离线天数清理：只含最后在线早于期限的终端", async () => {
    const preview = await testHub.hub.terminals.removeStale(30, true);
    assert.deepEqual({ ...preview }, { terminals: 1, usageRecords: 2, deliveries: 1 });
    assert.equal(testHub.hub.terminals.ids().length, 3);

    const removed = await testHub.hub.terminals.removeStale(30, false);
    assert.deepEqual({ ...removed }, { terminals: 1, usageRecords: 2, deliveries: 1 });
    assert.deepEqual(testHub.hub.terminals.ids(), [inactive.id, recent.id].sort());

    const wider = await testHub.hub.terminals.removeStale(1, false);
    assert.equal(wider.terminals, 1, "三天前的终端也超过一天期限，一秒前的在线终端不受影响");
    assert.deepEqual(testHub.hub.terminals.ids(), [recent.id]);
  });
});

describe("终端与消息的管理接口", () => {
  let testHub: TestHub;
  const first = terminalFixture(41);
  const second = terminalFixture(42);

  beforeEach(async () => {
    testHub = await createAdminTestHub();
    testHub.hub.terminals.sync(first, "10.0.0.1", Date.now() - 2 * DAY_MS);
    testHub.hub.terminals.sync(second, "10.0.0.2", Date.now());
  });

  afterEach(async () => {
    await testHub.dispose();
  });

  it("终端列表需要凭据，返回终端与模型版本", async () => {
    assert.equal((await callAdmin(testHub, "GET", "/terminals", { credential: null })).status, 401);
    const result = await callAdmin<{
      terminals: Array<{ id: string; online: boolean }>;
      modelVersion: { instanceId: string; revision: number };
    }>(testHub, "GET", "/terminals");
    assert.equal(result.status, 200);
    assert.deepEqual(
      result.body.data.terminals.map((item) => [item.id, item.online]),
      [
        [second.id, true],
        [first.id, false],
      ],
    );
    assert.equal(result.body.data.modelVersion.revision, 0);
    assert.match(result.body.data.modelVersion.instanceId, /^[0-9a-f-]{36}$/u);
  });

  it("删除终端：参数不合法 400，含在线终端 409，预览与删除均返回数量", async () => {
    const bad: unknown[] = [
      { ids: [] },
      { ids: ["not-a-uuid"] },
      { ids: Array.from({ length: 201 }, () => randomUUID()) },
      { ids: [first.id], extra: true },
      { ids: [first.id], dryRun: "yes" },
    ];
    for (const json of bad) {
      const response = await callAdmin(testHub, "POST", "/terminals/delete", { json });
      assert.equal(response.status, 400, JSON.stringify(json).slice(0, 80));
      assert.equal(response.body.msg, "请求参数不正确，请核对终端标识与天数");
    }

    const online = await callAdmin(testHub, "POST", "/terminals/delete", {
      json: { ids: [first.id, second.id] },
    });
    assert.equal(online.status, 409);
    assert.equal(online.body.msg, "所选终端中有 1 台在线，不能删除");

    const preview = await callAdmin<{ dryRun: boolean; terminals: number }>(
      testHub,
      "POST",
      "/terminals/delete",
      { json: { ids: [first.id], dryRun: true } },
    );
    assert.equal(preview.status, 200);
    assert.equal(preview.body.data.dryRun, true);
    assert.equal(preview.body.data.terminals, 1);
    assert.equal(testHub.hub.terminals.ids().length, 2);

    const removed = await callAdmin<{ terminals: number }>(testHub, "POST", "/terminals/delete", {
      json: { ids: [first.id] },
    });
    assert.equal(removed.body.data.terminals, 1);
    assert.deepEqual(testHub.hub.terminals.ids(), [second.id]);
  });

  it("清理离线终端：天数需为 1 至 3650 的整数", async () => {
    for (const offlineDays of [0, 3651, 1.5, "7"]) {
      const response = await callAdmin(testHub, "POST", "/terminals/cleanup", {
        json: { offlineDays },
      });
      assert.equal(response.status, 400, String(offlineDays));
    }
    const preview = await callAdmin<{ terminals: number; dryRun: boolean }>(
      testHub,
      "POST",
      "/terminals/cleanup",
      { json: { offlineDays: 1, dryRun: true } },
    );
    assert.equal(preview.body.data.terminals, 1);
    assert.equal(testHub.hub.terminals.ids().length, 2);

    const removed = await callAdmin<{ terminals: number }>(testHub, "POST", "/terminals/cleanup", {
      json: { offlineDays: 1 },
    });
    assert.equal(removed.body.data.terminals, 1);
    assert.deepEqual(testHub.hub.terminals.ids(), [second.id]);
  });

  it("发布消息：返回收件人统计，同一请求重放得到同一条，内容不同返回 409", async () => {
    const input = publishInput({ target: { kind: "clients", clientIds: [second.id, first.id] } });
    const published = await callAdmin<{
      message: {
        id: string;
        recipientCount: number;
        target: { kind: string; clientIds: string[] };
      };
    }>(testHub, "POST", "/messages", { json: input });
    assert.equal(published.status, 200);
    assert.equal(published.body.data.message.recipientCount, 2);
    assert.deepEqual(published.body.data.message.target.clientIds, [first.id, second.id].sort());

    const replay = await callAdmin<{ message: { id: string } }>(testHub, "POST", "/messages", {
      json: input,
    });
    assert.equal(replay.body.data.message.id, published.body.data.message.id);

    const conflict = await callAdmin(testHub, "POST", "/messages", {
      json: { ...input, body: "不同的正文" },
    });
    assert.equal(conflict.status, 409);
    assert.equal(conflict.body.msg, "同一发布请求的内容不同，请重新发送");

    const listed = await callAdmin<{ messages: Array<{ id: string }> }>(
      testHub,
      "GET",
      "/messages",
    );
    assert.deepEqual(
      listed.body.data.messages.map((message) => message.id),
      [published.body.data.message.id],
    );
  });

  it("发布消息：不合法的标题、正文、有效期与收件人返回 400", async () => {
    const invalid: Array<[string, Record<string, unknown>, string]> = [
      ["标题为空白", { title: "   " }, "消息标题应为 1 至 120 个字符的单行文本"],
      ["标题含换行", { title: "a\nb" }, "消息标题应为 1 至 120 个字符的单行文本"],
      ["正文为空", { body: "" }, "消息正文应为 1 至 4000 个字符的纯文本"],
      ["有效期已过", { expiresAt: Date.now() - 1_000 }, "消息有效期应在当前时间之后且不超过 30 天"],
      [
        "有效期超过 30 天",
        { expiresAt: Date.now() + 31 * DAY_MS },
        "消息有效期应在当前时间之后且不超过 30 天",
      ],
      [
        "收件人为空列表",
        { target: { kind: "clients", clientIds: [] } },
        "收件人必须是全部终端或有效的终端列表",
      ],
      ["收件人类型未知", { target: { kind: "group" } }, "收件人必须是全部终端或有效的终端列表"],
      [
        "收件终端不存在",
        { target: { kind: "clients", clientIds: [randomUUID()] } },
        "所选终端不存在",
      ],
    ];
    for (const [label, overrides, message] of invalid) {
      const response = await callAdmin(testHub, "POST", "/messages", {
        json: publishInput(overrides),
      });
      assert.equal(response.status, 400, label);
      assert.equal(response.body.msg, message, label);
    }
    const listed = await callAdmin<{ messages: unknown[] }>(testHub, "GET", "/messages");
    assert.deepEqual(listed.body.data.messages, []);
  });
});

describe("消息存储", () => {
  let testHub: TestHub;
  const terminal = terminalFixture(51);

  beforeEach(async () => {
    testHub = await createAdminTestHub();
    testHub.hub.terminals.sync(terminal, null, 1_000);
  });

  afterEach(async () => {
    await testHub.dispose();
  });

  it("发布给全部终端时，收件人是发布当下已登记的终端", () => {
    const message = testHub.hub.messages.publish(publishInput());
    testHub.hub.terminals.sync(terminalFixture(52), null, 2_000);
    assert.equal(message.recipientCount, 1);
    assert.deepEqual(
      testHub.hub.messages.pending(terminal.id).map((item) => item.id),
      [message.id],
    );
    assert.deepEqual(testHub.hub.messages.pending(terminalFixture(52).id), []);
  });

  it("没有终端时不能发布给全部终端", async () => {
    await testHub.hub.terminals.removeByIds([terminal.id], false);
    assert.throws(() => testHub.hub.messages.publish(publishInput()), {
      message: "没有可接收消息的收件人",
    });
  });

  it("待确认消息按发布顺序排列，已过期与已确认的不再出现", () => {
    const now = Date.now();
    const early = testHub.hub.messages.publish(publishInput({ expiresAt: now + 3_600_000 }));
    const late = testHub.hub.messages.publish(publishInput({ expiresAt: now + 7_200_000 }));
    assert.deepEqual(
      testHub.hub.messages.pending(terminal.id, now).map((item) => item.id),
      [early.id, late.id],
    );
    assert.deepEqual(
      testHub.hub.messages.pending(terminal.id, now + 5_400_000).map((item) => item.id),
      [late.id],
      "第一条已过期",
    );
    assert.equal(testHub.hub.messages.acknowledge(terminal.id, [early.id], now), 1);
    assert.deepEqual(
      testHub.hub.messages.pending(terminal.id, now).map((item) => item.id),
      [late.id],
    );
  });

  it("确认只对自己的未确认投递生效：重复、陌生标识、他人的消息都不计数", () => {
    const message = testHub.hub.messages.publish(publishInput());
    const stranger = terminalFixture(53);
    testHub.hub.terminals.sync(stranger, null, 2_000);
    assert.equal(testHub.hub.messages.acknowledge(stranger.id, [message.id]), 0);
    assert.equal(testHub.hub.messages.acknowledge(terminal.id, [randomUUID()]), 0);
    assert.equal(testHub.hub.messages.acknowledge(terminal.id, [message.id, message.id]), 1);
    assert.equal(testHub.hub.messages.acknowledge(terminal.id, [message.id]), 0);
    assert.throws(
      () =>
        testHub.hub.messages.acknowledge(
          terminal.id,
          Array.from({ length: 101 }, () => randomUUID()),
        ),
      HubMessageInputError,
    );
  });

  it("相同请求标识重放返回原消息，内容不同抛出冲突", () => {
    const input = publishInput();
    const first = testHub.hub.messages.publish(input);
    assert.equal(testHub.hub.messages.publish(input).id, first.id);
    assert.equal(testHub.hub.messages.list().length, 1);
    assert.throws(
      () => testHub.hub.messages.publish({ ...input, title: "另一个标题" }),
      HubMessageConflictError,
    );
  });

  it("观察者抛错不影响已提交的发布", () => {
    const stop = testHub.hub.messages.onDidPublish(() => {
      throw new Error("观察者失败");
    });
    const message = testHub.hub.messages.publish(publishInput());
    stop();
    assert.equal(testHub.hub.messages.list()[0]?.id, message.id);
  });

  it("消息列表最新的在前，并统计收件与确认数量", () => {
    const one = testHub.hub.messages.publish(publishInput({ title: "第一条" }));
    const two = testHub.hub.messages.publish(publishInput({ title: "第二条" }));
    testHub.hub.messages.acknowledge(terminal.id, [one.id]);
    const listed = testHub.hub.messages.list();
    assert.deepEqual(
      listed.map((item) => [item.title, item.recipientCount, item.acknowledgedCount]),
      [
        ["第二条", 1, 0],
        ["第一条", 1, 1],
      ],
    );
    assert.equal(listed[0]?.id, two.id);
  });
});
