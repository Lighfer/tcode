import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, it } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import {
  ControlInputError,
  MAX_CONTROL_WAIT_MS,
  type ControlSyncInput,
} from "../src/control/controlInput.js";
import type { ControlSyncReply } from "../src/control/hubControl.js";
import { HubMessageInputError } from "../src/store/hubMessages.js";
import { parseProviderPresetInput } from "../src/store/providerPresetInput.js";
import { TerminalCredentialError, TerminalInputError } from "../src/store/terminals.js";
import { createTestHub, type TestHub } from "./helpers.js";
import { otherCredential, terminalFixture } from "./terminalFixtures.js";

const CONTROL_URL = "http://hub.test/api/v1/client/control/sync";
const LONG_WAIT_MS = 5_000;
const RESPONSE_DEADLINE_MS = 2_000;

type TerminalInput = ControlSyncInput["terminal"];

function syncInput(
  terminal: TerminalInput,
  overrides: Partial<Omit<ControlSyncInput, "terminal">> = {},
): ControlSyncInput {
  return { terminal, acknowledgedMessageIds: [], waitMs: 0, ...overrides };
}

function addPreset(testHub: TestHub, name: string) {
  return testHub.hub.providerPresets.create(
    parseProviderPresetInput({
      name,
      apiType: "openai-chat-completions",
      baseUrl: "http://10.0.0.5:18112/v1",
      modelIds: ["qwen-27b"],
    }),
  );
}

function publishTo(
  testHub: TestHub,
  target: { kind: "all" } | { kind: "clients"; clientIds: string[] },
) {
  return testHub.hub.messages.publish({
    requestId: randomUUID(),
    title: "维护通知",
    body: "今晚 22 点升级。",
    target,
    expiresAt: Date.now() + 3_600_000,
  });
}

/** 记录 Promise 是否已结算，用来断言「仍在等待」，不依赖固定睡眠后再碰运气。 */
function track<T>(promise: Promise<T>) {
  const state = { settled: false };
  const done = promise.then((value) => {
    state.settled = true;
    return value;
  });
  return { state, done };
}

/** 等待结果，超过期限视为测试失败，避免坏实现让测试悬挂。 */
async function within<T>(promise: Promise<T>, label: string): Promise<T> {
  return Promise.race([
    promise,
    delay(RESPONSE_DEADLINE_MS).then(() => {
      throw new Error(`${label}：${RESPONSE_DEADLINE_MS} 毫秒内没有结束`);
    }),
  ]);
}

describe("控制同步服务", () => {
  let testHub: TestHub;

  beforeEach(async () => {
    testHub = await createTestHub();
  });

  afterEach(async () => {
    testHub.hub.control.dispose();
    await testHub.dispose();
  });

  const sync = (
    input: ControlSyncInput,
    peer: string | null = null,
    signal?: AbortSignal,
  ): Promise<ControlSyncReply> => testHub.hub.control.sync(input, peer, signal);

  it("首次同步下发完整模型配置并登记终端，版本一致后不再下发", async () => {
    const terminal = terminalFixture(1);
    addPreset(testHub, "内网");

    const first = await sync(syncInput(terminal), "::ffff:10.1.2.3");
    assert.equal(first.terminalId, terminal.id);
    assert.equal(first.models?.presets.length, 1);
    assert.deepEqual(first.modelVersion, {
      instanceId: first.models!.instanceId,
      revision: first.models!.revision,
    });
    assert.deepEqual(first.messages, []);
    assert.equal(typeof first.serverTime, "number");

    const [registered] = testHub.hub.terminals.list();
    assert.equal(registered?.ipAddress, "10.1.2.3", "IP 取自连接并去掉 IPv4 映射前缀");
    assert.equal(registered?.modelVersion, null, "首次同步没有携带版本，终端尚未确认任何版本");

    const second = await sync(syncInput({ ...terminal, modelVersion: first.modelVersion }));
    assert.equal(second.models, null);
    assert.deepEqual(testHub.hub.terminals.list()[0]?.modelVersion, first.modelVersion);
  });

  it("版本落后、修订号相同但实例标识不同的终端都会重新收到快照", async () => {
    const terminal = terminalFixture(2);
    const current = (await sync(syncInput(terminal))).modelVersion;

    addPreset(testHub, "新增");
    const behind = await sync(syncInput({ ...terminal, modelVersion: current }));
    assert.ok(behind.models, "修订号落后");
    assert.equal(behind.models?.revision, current.revision + 1);

    const otherInstance = await sync(
      syncInput({
        ...terminal,
        modelVersion: {
          instanceId: "11111111-1111-4111-8111-111111111111",
          revision: behind.modelVersion.revision,
        },
      }),
    );
    assert.ok(otherInstance.models, "实例标识不同视为另一个 Hub 的配置");
  });

  it("等待时间为 0 时，没有任何变化也立即返回", async () => {
    const terminal = terminalFixture(3);
    const current = (await sync(syncInput(terminal))).modelVersion;
    const startedAt = performance.now();
    const reply = await sync(syncInput({ ...terminal, modelVersion: current }));
    assert.equal(reply.models, null);
    assert.deepEqual(reply.messages, []);
    assert.ok(performance.now() - startedAt < 500);
  });

  it("长轮询在模型配置变更时被唤醒并带回新快照", async () => {
    const terminal = terminalFixture(4);
    const current = (await sync(syncInput(terminal))).modelVersion;
    const waiting = track(
      sync(syncInput({ ...terminal, modelVersion: current }, { waitMs: LONG_WAIT_MS })),
    );
    await delay(30);
    assert.equal(waiting.state.settled, false, "没有变化时继续等待");

    addPreset(testHub, "新增");
    const reply = await within(waiting.done, "模型变更唤醒");
    assert.equal(reply.models?.presets.length, 1);
    assert.equal(reply.modelVersion.revision, current.revision + 1);
  });

  it("长轮询只被发给自己的消息唤醒，其他终端继续等待", async () => {
    const receiver = terminalFixture(5);
    const bystander = terminalFixture(6);
    const current = (await sync(syncInput(receiver))).modelVersion;
    await sync(syncInput(bystander));
    const receiverAbort = new AbortController();
    const bystanderAbort = new AbortController();
    const receiverWait = track(
      sync(
        syncInput({ ...receiver, modelVersion: current }, { waitMs: LONG_WAIT_MS }),
        null,
        receiverAbort.signal,
      ),
    );
    const bystanderWait = track(
      sync(
        syncInput({ ...bystander, modelVersion: current }, { waitMs: LONG_WAIT_MS }),
        null,
        bystanderAbort.signal,
      ),
    );
    await delay(30);

    const message = publishTo(testHub, { kind: "clients", clientIds: [receiver.id] });
    const reply = await within(receiverWait.done, "收件人被唤醒");
    assert.deepEqual(
      reply.messages.map((item) => item.id),
      [message.id],
    );

    await delay(30);
    assert.equal(bystanderWait.state.settled, false, "非收件人不被唤醒");
    bystanderAbort.abort();
    const bystanderReply = await within(bystanderWait.done, "中止非收件人的等待");
    assert.deepEqual(bystanderReply.messages, []);
    receiverAbort.abort();
  });

  it("长轮询超时后返回没有变化的快照", async () => {
    const terminal = terminalFixture(7);
    const current = (await sync(syncInput(terminal))).modelVersion;
    const startedAt = performance.now();
    const reply = await sync(syncInput({ ...terminal, modelVersion: current }, { waitMs: 60 }));
    assert.ok(performance.now() - startedAt >= 50, "等满约定的等待时间");
    assert.equal(reply.models, null);
    assert.deepEqual(reply.messages, []);
  });

  it("客户端中止后立即结束等待；已经中止的请求不进入等待", async () => {
    const terminal = terminalFixture(8);
    const current = (await sync(syncInput(terminal))).modelVersion;
    const input = syncInput({ ...terminal, modelVersion: current }, { waitMs: LONG_WAIT_MS });

    const controller = new AbortController();
    const waiting = track(sync(input, null, controller.signal));
    await delay(30);
    assert.equal(waiting.state.settled, false);
    const abortedAt = performance.now();
    controller.abort();
    const reply = await within(waiting.done, "中止等待");
    assert.ok(performance.now() - abortedAt < 500);
    assert.equal(reply.models, null);

    const alreadyAborted = AbortSignal.abort();
    const startedAt = performance.now();
    await within(sync(input, null, alreadyAborted), "已中止的请求");
    assert.ok(performance.now() - startedAt < 500);
  });

  it("服务停止时释放所有等待，并拒绝新的同步", async () => {
    const terminal = terminalFixture(9);
    const current = (await sync(syncInput(terminal))).modelVersion;
    const waiting = track(
      sync(syncInput({ ...terminal, modelVersion: current }, { waitMs: LONG_WAIT_MS })),
    );
    await delay(30);

    testHub.hub.control.dispose();
    await within(waiting.done, "停止服务释放等待");
    await assert.rejects(async () => sync(syncInput(terminal)), {
      message: "Hub 控制同步服务已停止",
    });
  });

  it("确认消息后不再下发，且只更新自己的投递记录", async () => {
    const receiver = terminalFixture(10);
    const latecomer = terminalFixture(11);
    const current = (await sync(syncInput(receiver))).modelVersion;
    const message = publishTo(testHub, { kind: "all" });
    const base = { ...receiver, modelVersion: current };

    const delivered = await sync(syncInput(base));
    assert.deepEqual(
      delivered.messages.map((item) => item.id),
      [message.id],
    );
    const redelivered = await sync(syncInput(base));
    assert.equal(redelivered.messages.length, 1, "未确认前每次同步都会再次带上");

    const acknowledged = await sync(syncInput(base, { acknowledgedMessageIds: [message.id] }));
    assert.deepEqual(acknowledged.messages, []);
    assert.equal(testHub.hub.messages.list()[0]?.acknowledgedCount, 1);

    const outsider = await sync(syncInput(latecomer, { acknowledgedMessageIds: [message.id] }));
    assert.deepEqual(outsider.messages, [], "消息发布之后才登记的终端不是收件人");
    const [view] = testHub.hub.messages.list();
    assert.equal(view?.recipientCount, 1);
    assert.equal(view?.acknowledgedCount, 1);
  });

  it("整包输入先校验再登记：任何字段不合法都不会留下终端记录", async () => {
    const terminal = terminalFixture(12);
    const ids = Array.from({ length: 101 }, () => randomUUID());
    const cases: Array<[string, unknown, new (message?: string) => Error]> = [
      [
        "等待时间超过上限",
        syncInput(terminal, { waitMs: MAX_CONTROL_WAIT_MS + 1 }),
        ControlInputError,
      ],
      ["等待时间为负数", syncInput(terminal, { waitMs: -1 }), ControlInputError],
      ["等待时间不是整数", syncInput(terminal, { waitMs: 1.5 }), ControlInputError],
      ["请求体是数组", [], ControlInputError],
      ["请求体为空值", null, ControlInputError],
      ["缺少终端元信息", { acknowledgedMessageIds: [], waitMs: 0 }, TerminalInputError],
      [
        "确认列表含非法标识",
        syncInput(terminal, { acknowledgedMessageIds: ["not-a-uuid"] }),
        HubMessageInputError,
      ],
      [
        "确认列表超过 100 条",
        syncInput(terminal, { acknowledgedMessageIds: ids }),
        HubMessageInputError,
      ],
    ];
    for (const [label, input, expected] of cases) {
      await assert.rejects(async () => sync(input as ControlSyncInput), expected, label);
      assert.deepEqual(testHub.hub.terminals.list(), [], `${label}：不应登记终端`);
    }
  });

  it("凭据与已登记终端不符时拒绝同步，不更新心跳", async () => {
    const terminal = terminalFixture(13);
    testHub.hub.terminals.sync(terminal, null, 1_000);

    await assert.rejects(
      async () => sync(syncInput({ ...terminal, credential: otherCredential(13) })),
      TerminalCredentialError,
    );
    assert.equal(testHub.hub.terminals.list()[0]?.lastSeenAt, 1_000);
  });

  it("正在等待的控制同步数量随等待、消息唤醒、取消与超时变化", async () => {
    const first = terminalFixture(14);
    const second = terminalFixture(15);
    const third = terminalFixture(16);
    const firstVersion = (await sync(syncInput(first))).modelVersion;
    const secondVersion = (await sync(syncInput(second))).modelVersion;
    const thirdVersion = (await sync(syncInput(third))).modelVersion;
    assert.equal(testHub.hub.control.waitingCount(), 0);

    const aborter = new AbortController();
    const waitFirst = track(
      sync(syncInput({ ...first, modelVersion: firstVersion }, { waitMs: LONG_WAIT_MS })),
    );
    const waitSecond = track(
      sync(
        syncInput({ ...second, modelVersion: secondVersion }, { waitMs: LONG_WAIT_MS }),
        null,
        aborter.signal,
      ),
    );
    const waitThird = track(
      sync(syncInput({ ...third, modelVersion: thirdVersion }, { waitMs: 100 })),
    );
    assert.equal(testHub.hub.control.waitingCount(), 3);

    publishTo(testHub, { kind: "clients", clientIds: [first.id] });
    await within(waitFirst.done, "消息唤醒收件人");
    assert.equal(testHub.hub.control.waitingCount(), 2, "只有收件人结束等待");

    aborter.abort();
    await within(waitSecond.done, "取消结束等待");
    assert.equal(testHub.hub.control.waitingCount(), 1);

    await within(waitThird.done, "等待超时");
    assert.equal(testHub.hub.control.waitingCount(), 0);
  });
});

describe("控制同步接口", () => {
  let testHub: TestHub;

  beforeEach(async () => {
    testHub = await createTestHub();
  });

  afterEach(async () => {
    testHub.hub.control.dispose();
    await testHub.dispose();
  });

  const post = async (body?: string, init: RequestInit = {}): Promise<Response> =>
    await testHub.app.request(CONTROL_URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
      ...init,
    });

  it("返回统一信封与完整快照，响应禁止缓存", async () => {
    const terminal = terminalFixture(21);
    addPreset(testHub, "内网");
    const response = await post(JSON.stringify(syncInput(terminal)));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    const body = (await response.json()) as {
      code: number;
      success: boolean;
      msg: string;
      data: ControlSyncReply;
    };
    assert.equal(body.code, 0);
    assert.equal(body.success, true);
    assert.equal(body.data.terminalId, terminal.id);
    assert.equal(body.data.models?.presets.length, 1);
    assert.deepEqual(body.data.messages, []);
    assert.equal(typeof body.data.serverTime, "number");
  });

  it("请求体为空、不是 JSON、超过 32 KiB 分别返回 400、400、413", async () => {
    const empty = await post(undefined);
    assert.equal(empty.status, 400);
    assert.equal(((await empty.json()) as { msg: string }).msg, "控制同步请求不能为空");

    const malformed = await post("{not json");
    assert.equal(malformed.status, 400);
    assert.equal(((await malformed.json()) as { msg: string }).msg, "控制同步请求不是合法 JSON");

    const oversized = await post(
      JSON.stringify({ ...syncInput(terminalFixture(22)), padding: "x".repeat(33 * 1024) }),
    );
    assert.equal(oversized.status, 413);
    assert.equal(((await oversized.json()) as { msg: string }).msg, "控制同步请求超过 32 KiB");
  });

  it("字段不合法返回 400，凭据不符返回 403 且不更新心跳", async () => {
    const terminal = terminalFixture(23);
    testHub.hub.terminals.sync(terminal, null, 2_000);

    const invalid = await post(
      JSON.stringify(syncInput(terminal, { waitMs: MAX_CONTROL_WAIT_MS + 1 })),
    );
    assert.equal(invalid.status, 400);

    const badTerminal = await post(JSON.stringify(syncInput({ ...terminal, id: "not-a-uuid" })));
    assert.equal(badTerminal.status, 400);

    const badAcknowledgement = await post(
      JSON.stringify(syncInput(terminal, { acknowledgedMessageIds: ["x"] })),
    );
    assert.equal(badAcknowledgement.status, 400);

    const forged = await post(
      JSON.stringify(syncInput({ ...terminal, credential: otherCredential(23) })),
    );
    assert.equal(forged.status, 403);
    assert.equal(((await forged.json()) as { msg: string }).msg, "终端凭据不匹配");
    assert.equal(testHub.hub.terminals.list()[0]?.lastSeenAt, 2_000);
  });

  it("客户端断开连接后，长轮询请求立即以无变化的快照结束", async () => {
    const terminal = terminalFixture(24);
    const current = (await testHub.hub.control.sync(syncInput(terminal), null)).modelVersion;
    const controller = new AbortController();
    const pending = track(
      post(
        JSON.stringify(syncInput({ ...terminal, modelVersion: current }, { waitMs: LONG_WAIT_MS })),
        { signal: controller.signal },
      ),
    );
    await delay(30);
    assert.equal(pending.state.settled, false);

    const abortedAt = performance.now();
    controller.abort();
    const response = await within(pending.done, "断开连接后的响应");
    assert.ok(performance.now() - abortedAt < 500);
    assert.equal(response.status, 200);
    assert.equal(((await response.json()) as { data: ControlSyncReply }).data.models, null);
  });
});
