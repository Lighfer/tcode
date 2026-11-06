import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CuaHelperLifecycleManager,
  markCuaProductHelperAgentEnvUnavailable,
  hasCuaProductHelperAgentEnvUnavailable,
  pendingCuaProductHelperRecoveryGeneration,
  commitCuaProductHelperRecoveryGeneration,
} from "./broker-server.js";
import { mintBrokerSocketPath } from "./broker.js";

test("并发获取只创建一个 helper，退出后不能创建晚到世代", async () => {
  let created = 0;
  let stopped = 0;
  const owner = new CuaHelperLifecycleManager(async () => {
    stopped += 1;
  });
  const options = {
    isAdmitted: () => true,
    shouldRetainCurrent: () => true,
    create: () => ({ generation: ++created }),
  };
  const handles = await Promise.all(Array.from({ length: 8 }, () => owner.acquire(options)));
  assert.equal(created, 1);
  assert.ok(handles.every((item) => item === handles[0]));
  await owner.dispose();
  assert.equal(stopped, 1);
  assert.equal(await owner.acquire(options), undefined);
  assert.equal(created, 1);
});

test("关闭和升级在安全边界收回旧实例", async () => {
  const stopped = [];
  const owner = new CuaHelperLifecycleManager(async (instance) => {
    stopped.push(instance.version);
  });
  const first = await owner.acquire({
    isAdmitted: () => true,
    shouldRetainCurrent: () => true,
    create: () => ({ version: "0.6.4" }),
  });
  await owner.reconcile(() => true);
  assert.equal(owner.peek(), first);
  await owner.reconcile(() => false);
  assert.equal(owner.peek(), undefined);
  assert.deepEqual(stopped, ["0.6.4"]);
  const next = await owner.acquire({
    isAdmitted: () => true,
    shouldRetainCurrent: () => false,
    create: () => ({ version: "0.6.5" }),
  });
  assert.equal(next.version, "0.6.5");
  await owner.acquire({
    isAdmitted: () => false,
    shouldRetainCurrent: () => false,
    create: () => assert.fail("禁用时不得创建"),
  });
  assert.deepEqual(stopped, ["0.6.4", "0.6.5"]);
});

test("恢复标记按 host 隔离，Windows 使用原版随机管道", () => {
  const a = {};
  const b = {};
  markCuaProductHelperAgentEnvUnavailable(a);
  assert.equal(hasCuaProductHelperAgentEnvUnavailable(a), true);
  assert.equal(hasCuaProductHelperAgentEnvUnavailable(b), false);
  const observed = pendingCuaProductHelperRecoveryGeneration(a);
  assert.equal(commitCuaProductHelperRecoveryGeneration(a, observed), true);
  assert.equal(hasCuaProductHelperAgentEnvUnavailable(a), false);
  if (process.platform === "win32")
    assert.match(mintBrokerSocketPath(), /^\\\\\.\\pipe\\zcode-cua-helper-[a-f0-9]{16}$/);
});
