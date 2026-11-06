// 设置页「电脑控制」的运行时不可用原因：原因码 → 文案映射，以及「最后请求优先」的状态查询。
// 约定见 src/settings/computerUseRuntimeStatus.spec.md。
import assert from "node:assert/strict";
import test from "node:test";
import type { ComputerUseRuntimeStatus } from "@tcode/services";
import enUS from "../src/i18n/locales/en-US.js";
import zhCN from "../src/i18n/locales/zh-CN.js";
import { describeComputerUseRuntimeFailure } from "../src/lib/computerUseRuntimeFailure.js";
import {
  createComputerUseRuntimeStatusQuery,
  resolveComputerUseRuntimeNoticeContext,
  type ComputerUseRuntimeStatusSnapshot,
} from "../src/lib/computerUseRuntimeStatusQuery.js";

const FULL_DETAILS = {
  pluginVersion: "0.6.6",
  minimumClientVersion: "0.0.18",
  requiredElectronVersion: "44.7.0",
};
const KNOWN_CODES = [
  "platform_unsupported",
  "package_unavailable",
  "package_invalid",
  "manifest_incompatible",
  "client_version_unsupported",
  "electron_incompatible",
  "integrity_failed",
  "version_mismatch",
  "unknown",
] as const;
const REASON_PREFIX = "settings.computerUse.runtime.reason.";
const UI_KEYS = [
  "settings.computerUse.runtime.title",
  "settings.computerUse.runtime.recheck",
  "settings.computerUse.runtime.rechecking",
];

function placeholdersOf(message: string): string[] {
  return [...message.matchAll(/\{(\w+)\}/g)].map((match) => match[1] ?? "").sort();
}

test("每个原因码映射到各自的文案键，版本事实作为占位符值传入", () => {
  for (const code of KNOWN_CODES) {
    const described = describeComputerUseRuntimeFailure({ code, details: FULL_DETAILS });
    assert.equal(described.id, `${REASON_PREFIX}${code}`, code);
  }
  assert.deepEqual(
    describeComputerUseRuntimeFailure({ code: "client_version_unsupported", details: FULL_DETAILS })
      .values,
    { pluginVersion: "0.6.6", minimumClientVersion: "0.0.18" },
  );
  assert.deepEqual(
    describeComputerUseRuntimeFailure({ code: "electron_incompatible", details: FULL_DETAILS })
      .values,
    { pluginVersion: "0.6.6", requiredElectronVersion: "44.7.0" },
  );
});

test("未知原因码与缺少所需版本事实时显示通用说明，不展示原始内容", () => {
  const unknown = `${REASON_PREFIX}unknown`;
  const futureCode = "from_a_newer_host" as unknown as (typeof KNOWN_CODES)[number];
  assert.equal(describeComputerUseRuntimeFailure({ code: futureCode }).id, unknown);
  // 原因码来自 Host：对象原型上的名字不能被当成原因码。
  for (const name of ["toString", "constructor", "__proto__", "hasOwnProperty"]) {
    assert.equal(
      describeComputerUseRuntimeFailure({ code: name as unknown as (typeof KNOWN_CODES)[number] })
        .id,
      unknown,
      `原型名 ${name} 不应被当作原因码`,
    );
  }
  assert.equal(
    describeComputerUseRuntimeFailure({ code: "client_version_unsupported" }).id,
    unknown,
  );
  assert.equal(
    describeComputerUseRuntimeFailure({
      code: "client_version_unsupported",
      details: { pluginVersion: "0.6.6" },
    }).id,
    unknown,
  );
  assert.equal(
    describeComputerUseRuntimeFailure({
      code: "electron_incompatible",
      details: { requiredElectronVersion: "44.7.0" },
    }).id,
    unknown,
  );
});

test("中英文文案键齐全，占位符一致，且都能被各原因码取到", () => {
  const ids = new Set<string>(UI_KEYS);
  for (const code of KNOWN_CODES) {
    ids.add(describeComputerUseRuntimeFailure({ code, details: FULL_DETAILS }).id);
  }
  for (const id of ids) {
    const zh = (zhCN as Record<string, string>)[id];
    const en = (enUS as Record<string, string>)[id];
    assert.ok(zh, `缺少中文文案：${id}`);
    assert.ok(en, `缺少英文文案：${id}`);
    assert.deepEqual(placeholdersOf(zh), placeholdersOf(en), `占位符不一致：${id}`);
  }
  // 带版本事实的两条文案必须真的使用对应占位符，否则版本信息不会出现在界面上。
  assert.deepEqual(
    placeholdersOf((zhCN as Record<string, string>)[`${REASON_PREFIX}client_version_unsupported`]!),
    ["minimumClientVersion", "pluginVersion"],
  );
  assert.deepEqual(
    placeholdersOf((zhCN as Record<string, string>)[`${REASON_PREFIX}electron_incompatible`]!),
    ["pluginVersion", "requiredElectronVersion"],
  );
});

const UNAVAILABLE: ComputerUseRuntimeStatus = {
  state: "unavailable",
  failure: { code: "integrity_failed" },
};
const READY: ComputerUseRuntimeStatus = { state: "ready", pluginVersion: "0.6.6" };

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function recorder() {
  const snapshots: ComputerUseRuntimeStatusSnapshot[] = [];
  const errors: unknown[] = [];
  return {
    snapshots,
    errors,
    onSnapshot: (snapshot: ComputerUseRuntimeStatusSnapshot) => snapshots.push(snapshot),
    onError: (error: unknown) => errors.push(error),
  };
}

test("状态查询：先发起的请求晚返回时被丢弃，只采用最后一次请求", async () => {
  const first = deferred<ComputerUseRuntimeStatus>();
  const second = deferred<ComputerUseRuntimeStatus>();
  const pending = [first, second];
  const seen = recorder();
  const query = createComputerUseRuntimeStatusQuery({
    load: () => pending.shift()!.promise,
    onSnapshot: seen.onSnapshot,
    onError: seen.onError,
  });
  query.run();
  query.run();
  second.resolve(READY);
  await second.promise;
  first.resolve(UNAVAILABLE);
  await first.promise;
  await Promise.resolve();
  const last = seen.snapshots.at(-1);
  assert.deepEqual(last, { status: READY, checking: false });
  assert.ok(
    !seen.snapshots.some((snapshot) => snapshot.status?.state === "unavailable"),
    "过期请求的结果不得进入界面",
  );
});

test("状态查询：销毁后的返回与失败都不再更新界面", async () => {
  const late = deferred<ComputerUseRuntimeStatus>();
  const seen = recorder();
  const query = createComputerUseRuntimeStatusQuery({
    load: () => late.promise,
    onSnapshot: seen.onSnapshot,
    onError: seen.onError,
  });
  query.run();
  const emittedBeforeDispose = seen.snapshots.length;
  query.dispose();
  late.resolve(UNAVAILABLE);
  await late.promise;
  await Promise.resolve();
  assert.equal(seen.snapshots.length, emittedBeforeDispose);
  query.run();
  assert.equal(seen.snapshots.length, emittedBeforeDispose, "销毁后不再发起查询");

  const failing = deferred<ComputerUseRuntimeStatus>();
  const seenFailure = recorder();
  const disposedQuery = createComputerUseRuntimeStatusQuery({
    load: () => failing.promise,
    onSnapshot: seenFailure.onSnapshot,
    onError: seenFailure.onError,
  });
  disposedQuery.run();
  disposedQuery.dispose();
  failing.reject(new Error("通道已关闭"));
  await failing.promise.catch(() => undefined);
  await Promise.resolve();
  assert.deepEqual(seenFailure.errors, []);
});

test("状态查询：重新检测期间保留上一次结果；通道失败时清空并通知，不伪造状态", async () => {
  const second = deferred<ComputerUseRuntimeStatus>();
  const loads = [
    () => Promise.resolve(UNAVAILABLE),
    () => second.promise,
    () => Promise.reject(new Error("RPC 失败")),
    () => Promise.resolve(UNAVAILABLE),
  ];
  const seen = recorder();
  let calls = 0;
  const query = createComputerUseRuntimeStatusQuery({
    load: () => loads[calls++]!(),
    onSnapshot: seen.onSnapshot,
    onError: seen.onError,
  });

  query.run();
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(seen.snapshots.at(-1), { status: UNAVAILABLE, checking: false });

  query.run();
  assert.deepEqual(
    seen.snapshots.at(-1),
    { status: UNAVAILABLE, checking: true },
    "重新检测期间保留上一次结果，只标记检测中",
  );
  second.resolve(READY);
  await second.promise;
  await Promise.resolve();
  assert.deepEqual(seen.snapshots.at(-1), { status: READY, checking: false });

  query.run();
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(seen.snapshots.at(-1), { status: null, checking: false });
  assert.equal(seen.errors.length, 1);
  assert.match(String(seen.errors[0]), /RPC 失败/);

  // 通道失败后事实未知：之后再次检测期间不得带出失败前的旧结果。
  query.run();
  assert.deepEqual(
    seen.snapshots.at(-1),
    { status: null, checking: true },
    "失败后重新检测不沿用失败前的结果",
  );
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(seen.snapshots.at(-1), { status: UNAVAILABLE, checking: false });
});

test("状态查询：load 同步抛错也按通道失败处理", async () => {
  const seen = recorder();
  const query = createComputerUseRuntimeStatusQuery({
    load: () => {
      throw new Error("服务未就绪");
    },
    onSnapshot: seen.onSnapshot,
    onError: seen.onError,
  });
  query.run();
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(seen.snapshots.at(-1), { status: null, checking: false });
  assert.equal(seen.errors.length, 1);
});

const NOTICE_BASE = {
  pluginEnabled: true,
  supportsLocalWindows: true,
  operationInFlight: false,
  pluginVersion: "0.6.6",
  packageStatus: undefined,
} as const;

test("查询上下文：未启用、非 Windows 本机或该插件有在途操作时不给出上下文", () => {
  assert.ok(resolveComputerUseRuntimeNoticeContext(NOTICE_BASE), "启用且空闲时给出上下文");
  assert.equal(
    resolveComputerUseRuntimeNoticeContext({ ...NOTICE_BASE, pluginEnabled: false }),
    null,
  );
  assert.equal(
    resolveComputerUseRuntimeNoticeContext({ ...NOTICE_BASE, supportsLocalWindows: false }),
    null,
  );
  // 启用开关是乐观更新：在途时 Host 可能还没落盘，此时查询会读到旧状态。
  assert.equal(
    resolveComputerUseRuntimeNoticeContext({ ...NOTICE_BASE, operationInFlight: true }),
    null,
  );
});

test("查询上下文：刷新键随插件版本与安装包状态变化，二者不变时保持不变", () => {
  const keyOf = (patch: Partial<typeof NOTICE_BASE> = {}) =>
    resolveComputerUseRuntimeNoticeContext({ ...NOTICE_BASE, ...patch } as typeof NOTICE_BASE)
      ?.refreshKey;
  assert.equal(keyOf(), keyOf());
  assert.notEqual(keyOf(), keyOf({ pluginVersion: "0.6.7" }));
  assert.notEqual(keyOf(), keyOf({ packageStatus: "missing" as never }));
  // 拼接不能产生歧义：版本恰为 "missing" 与状态为 missing 是不同的上下文。
  assert.notEqual(
    keyOf({ pluginVersion: "missing", packageStatus: undefined }),
    keyOf({ pluginVersion: undefined as never, packageStatus: "missing" as never }),
  );
  // 在途操作结束后，同一版本得到同一个键：重新挂载即可，不需要额外的版本变化。
  assert.equal(keyOf({ operationInFlight: false }), keyOf());
});
