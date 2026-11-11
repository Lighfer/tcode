import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
  TerminalCapacityError,
  TerminalCredentialError,
  TerminalStore,
} from "../src/store/terminals.js";
import { createTestHub, type TestHub } from "./helpers.js";
import { otherCredential, terminalFixture } from "./terminalFixtures.js";

describe("终端登记总数上限（存储层）", () => {
  let testHub: TestHub;

  beforeEach(async () => {
    testHub = await createTestHub();
  });

  afterEach(async () => {
    await testHub.dispose();
  });

  const count = (): number =>
    (testHub.hub.db.prepare("SELECT COUNT(*) AS n FROM terminals").get() as { n: number }).n;

  it("达到上限后拒绝新的安装标识，异常信息带上限与当前数量，且不写库", () => {
    const store = new TerminalStore(testHub.hub.db, { maxTerminals: 2 });
    store.sync(terminalFixture(1), null);
    store.sync(terminalFixture(2), null);

    assert.throws(
      () => store.sync(terminalFixture(3), null),
      (error) =>
        error instanceof TerminalCapacityError &&
        error.limit === 2 &&
        error.current === 2 &&
        error.message.includes("上限 2（当前 2）"),
    );
    assert.equal(count(), 2);
  });

  it("已登记终端在上限处仍可心跳，凭据不匹配仍按凭据错误拒绝", () => {
    const store = new TerminalStore(testHub.hub.db, { maxTerminals: 1 });
    const first = terminalFixture(1);
    store.sync(first, "10.0.0.1", 1_000);

    const refreshed = store.sync(first, "10.0.0.2", 2_000);

    assert.equal(refreshed.lastSeenAt, 2_000);
    assert.equal(refreshed.ipAddress, "10.0.0.2");
    assert.throws(
      () => store.sync({ ...first, credential: otherCredential(1) }, null),
      TerminalCredentialError,
    );
  });

  it("清理出空位后可以登记新终端", async () => {
    const store = new TerminalStore(testHub.hub.db, { maxTerminals: 1 });
    const first = terminalFixture(1);
    store.sync(first, null, Date.now() - 86_400_000);
    assert.throws(() => store.sync(terminalFixture(2), null), TerminalCapacityError);

    await store.removeByIds([first.id], false);
    store.sync(terminalFixture(2), null);

    assert.equal(count(), 1);
  });

  it("上限为 0 或未设置时不限制数量", () => {
    for (const options of [{ maxTerminals: 0 }, {}]) {
      const store = new TerminalStore(testHub.hub.db, options);
      for (let index = 1; index <= 5; index += 1) store.sync(terminalFixture(index), null);
    }

    assert.equal(count(), 5);
  });
});
