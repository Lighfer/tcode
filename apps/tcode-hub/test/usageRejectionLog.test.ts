import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock, type Mock } from "node:test";
import { createTestHub, type TestHub } from "./helpers.js";
import { otherCredential, terminalFixture } from "./terminalFixtures.js";
import { usageEvent } from "./usageFixtures.js";

const ENDPOINT = "http://hub.test/api/v1/client/usage";

describe("用量批次被拒绝时的日志", () => {
  let testHub: TestHub;
  let warn: Mock<typeof console.warn>;

  beforeEach(async () => {
    testHub = await createTestHub();
    warn = mock.method(console, "warn", () => {});
  });

  afterEach(async () => {
    warn.mock.restore();
    await testHub.dispose();
  });

  const post = (body: unknown) =>
    testHub.app.request(ENDPOINT, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  const warnings = () => warn.mock.calls.map((call) => String(call.arguments[0]));

  it("事件字段不合法：记录终端标识与出错字段，不记录事件内容与凭据", async () => {
    const terminal = terminalFixture(1);
    const response = await post({
      terminal,
      events: [{ ...usageEvent(1), status: "机密状态取值", prompt: "机密提示词内容" }],
    });

    assert.equal(response.status, 400);
    const lines = warnings();
    assert.equal(lines.length, 1);
    assert.match(
      lines[0]!,
      /\[警告\] 用量批次格式不正确（终端 00000000-0000-4000-8000-000000000001）：/u,
    );
    assert.match(lines[0]!, /events\.0\.status/u);
    for (const secret of ["机密状态取值", "机密提示词内容", terminal.credential]) {
      assert.ok(!lines[0]!.includes(secret), `日志不应包含 ${secret}`);
    }
  });

  it("缺少事件列表：记录缺失的字段", async () => {
    const response = await post({ terminal: terminalFixture(2) });

    assert.equal(response.status, 400);
    const [line] = warnings();
    assert.match(line!, /终端 00000000-0000-4000-8000-000000000002/u);
    assert.match(line!, /events/u);
  });

  it("终端元信息不合法：原因来自终端校验，终端标识格式不对时记为未知且不回显请求里的字符串", async () => {
    const response = await post({
      terminal: { ...terminalFixture(3), id: "不是UUID<script>" },
      events: [usageEvent(1)],
    });

    assert.equal(response.status, 400);
    const [line] = warnings();
    assert.match(line!, /终端 未知）：.*终端 ID 格式不正确/u);
    assert.ok(!line!.includes("<script>"));
  });

  it("校验之外的业务拒绝（时间过远、重复事件）记录具体原因", async () => {
    const terminal = terminalFixture(4);
    const future = await post({
      terminal,
      events: [usageEvent(1, { startedAt: Date.now() + 3 * 86_400_000 })],
    });
    const duplicate = await post({ terminal, events: [usageEvent(2), usageEvent(2)] });

    assert.equal(future.status, 400);
    assert.equal(duplicate.status, 400);
    const lines = warnings();
    assert.equal(lines.length, 2);
    assert.match(lines[0]!, /用量记录时间不能晚于当前时间一天/u);
    assert.match(lines[1]!, /同一批次不能包含重复用量记录/u);
  });

  it("原因最多列出前几项、限制长度且为单行", async () => {
    const invalidEvents = Array.from({ length: 100 }, (_, index) => ({
      ...usageEvent(index + 1),
      status: "无效状态",
      durationMs: -1,
    }));
    const response = await post({ terminal: terminalFixture(5), events: invalidEvents });

    assert.equal(response.status, 400);
    const [line] = warnings();
    assert.ok(line!.length < 600, `长度 ${line!.length}`);
    assert.ok(!/[\r\n]/u.test(line!.replace(/^.*\[警告\] /u, "")));
    assert.match(line!, /events\.0\./u);
    assert.ok(!line!.includes("events.99"), "只列出前几项");
  });

  it("请求体不是合法 JSON、凭据不符与合法批次都不产生批次校验警告", async () => {
    const terminal = terminalFixture(6);
    const malformed = await testHub.app.request(ENDPOINT, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{不是 JSON",
    });
    const accepted = await post({ terminal, events: [usageEvent(1)] });
    const forged = await post({
      terminal: { ...terminal, credential: otherCredential(6) },
      events: [usageEvent(2)],
    });

    assert.equal(malformed.status, 400);
    assert.equal(accepted.status, 200);
    assert.equal(forged.status, 403);
    assert.deepEqual(warnings(), []);
  });
});
