import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createLeaseToolTableVersion,
  nextToolTableVersion,
  type LeaseToolTableVersion,
} from "./tool-table-version.js";

interface Connection {
  key: string;
  version: number;
}

/** 以连接快照列表的形式读取租约版本，贴近连接池里“连接键 + 适配器当前版本”的调用方式。 */
function read(lease: LeaseToolTableVersion, connections: readonly Connection[]): number {
  const versions = new Map(connections.map((connection) => [connection.key, connection.version]));
  return lease.read(versions.keys(), (key) => versions.get(key) ?? 0);
}

test("版本戳在进程内严格递增", () => {
  const first = nextToolTableVersion();
  const second = nextToolTableVersion();
  const third = nextToolTableVersion();

  assert.ok(second > first, `第二个版本戳 ${second} 应大于第一个 ${first}`);
  assert.ok(third > second, `第三个版本戳 ${third} 应大于第二个 ${second}`);
});

test("没有任何变化时重复读取得到同一个版本", () => {
  const lease = createLeaseToolTableVersion();
  const connections = [{ key: "a", version: nextToolTableVersion() }];

  const first = read(lease, connections);

  assert.equal(read(lease, connections), first);
  assert.equal(read(lease, connections), first);
});

test("适配器版本推进后租约版本变大", () => {
  const lease = createLeaseToolTableVersion();
  const before = read(lease, [{ key: "a", version: nextToolTableVersion() }]);

  const after = read(lease, [{ key: "a", version: nextToolTableVersion() }]);

  assert.ok(after > before, `适配器版本推进后租约版本应变大: before=${before}, after=${after}`);
});

test("新增服务器使版本变大，即使新服务器的适配器版本更旧", () => {
  const lease = createLeaseToolTableVersion();
  const older = { key: "older", version: nextToolTableVersion() };
  const newer = { key: "newer", version: nextToolTableVersion() };
  const before = read(lease, [newer]);

  const after = read(lease, [newer, older]);

  assert.ok(after > before, `新增服务器后租约版本应变大: before=${before}, after=${after}`);
});

test("释放服务器使版本变大，即使离开的适配器版本最大", () => {
  const lease = createLeaseToolTableVersion();
  const kept = { key: "kept", version: nextToolTableVersion() };
  const leaving = { key: "leaving", version: nextToolTableVersion() };
  const before = read(lease, [kept, leaving]);

  const after = read(lease, [kept]);

  assert.ok(after > before, `释放服务器后租约版本应变大: before=${before}, after=${after}`);
});

test("离开一个服务器的同时另一个服务器推进版本，不会恰好与旧值相等", () => {
  // 求和做法在这里会漏刷新：离开的版本从和里消失，抵消了另一个服务器的推进。
  const lease = createLeaseToolTableVersion();
  const leaving = { key: "leaving", version: nextToolTableVersion() };
  const staying = { key: "staying", version: nextToolTableVersion() };
  const before = read(lease, [leaving, staying]);

  const after = read(lease, [{ key: "staying", version: nextToolTableVersion() }]);

  assert.notEqual(after, before);
  assert.ok(after > before, `版本只增不减: before=${before}, after=${after}`);
});

test("连接记录被回收（版本为 0）而连接键保留时，版本既不下降也不推进", () => {
  const lease = createLeaseToolTableVersion();
  const before = read(lease, [{ key: "a", version: nextToolTableVersion() }]);

  const after = read(lease, [{ key: "a", version: 0 }]);

  assert.equal(after, before);
});

test("同连接键下适配器被新实例替换后版本变大", () => {
  const lease = createLeaseToolTableVersion();
  const before = read(lease, [{ key: "a", version: nextToolTableVersion() }]);
  read(lease, [{ key: "a", version: 0 }]);

  const after = read(lease, [{ key: "a", version: nextToolTableVersion() }]);

  assert.ok(after > before, `替换后的新适配器应使版本变大: before=${before}, after=${after}`);
});

test("连接键的排列顺序和重复出现都不影响集合判断", () => {
  const lease = createLeaseToolTableVersion();
  const a = { key: "a", version: nextToolTableVersion() };
  const b = { key: "b", version: nextToolTableVersion() };
  const before = read(lease, [a, b]);

  assert.equal(read(lease, [b, a]), before);
  assert.equal(
    lease.read(["b", "a", "b"], (key) => (key === "a" ? a.version : b.version)),
    before,
  );
});

test("键中含分隔符时不同的键集合不会被误判为相同", () => {
  const lease = createLeaseToolTableVersion();
  const stamp = nextToolTableVersion();
  const before = read(lease, [{ key: "a\nb", version: stamp }]);

  const after = read(lease, [
    { key: "a", version: stamp },
    { key: "b", version: stamp },
  ]);

  assert.ok(after > before, `键集合不同应推进版本: before=${before}, after=${after}`);
});
