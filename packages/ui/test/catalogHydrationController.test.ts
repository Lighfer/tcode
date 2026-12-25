import assert from "node:assert/strict";
import test from "node:test";
import {
  createCatalogHydrationController,
  type CatalogHydrationStatus,
} from "../src/v4/composer/catalogHydrationController.js";

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

test("目录水合控制器：同代共享在飞请求，作废后旧代成功结果不写回、新代结果生效", async () => {
  let version = 1;
  const first = createDeferred<string>();
  const second = createDeferred<string>();
  const hydrations: number[] = [];
  const applied: string[] = [];
  const statuses: CatalogHydrationStatus[] = [];
  const infos: string[] = [];
  const controller = createCatalogHydrationController<string>({
    readVersion: () => version,
    logger: {
      info: (message) => infos.push(message),
      warn: () => {},
    },
  });
  const input = (promise: Promise<string>, key = "workspace-a") => ({
    workspaceKey: key,
    version,
    hydrate: () => {
      hydrations.push(version);
      return promise;
    },
    apply: (result: string) => applied.push(result),
    setStatus: (status: CatalogHydrationStatus) => statuses.push(status),
  });

  const firstFlight = controller.start(input(first.promise));
  assert.equal(controller.hasCurrentFlight("workspace-a", 1), true);
  const duplicate = controller.start(input(Promise.resolve("duplicate")));
  assert.equal(hydrations.length, 1, "同代重复触发必须共享在飞请求");
  assert.equal(duplicate, firstFlight, "重复触发应直接返回同一在飞 Promise");

  version = 2;
  const secondFlight = controller.start(input(second.promise));
  assert.equal(hydrations.length, 2);
  assert.equal(controller.hasCurrentFlight("workspace-a", 2), true);

  first.resolve("旧目录");
  await firstFlight;
  assert.deepEqual(applied, [], "旧代读取结果不得覆盖当前目录");
  assert.equal(controller.hasCurrentFlight("workspace-a", 2), true, "旧代收口不得清理新代 flight");
  assert.match(infos.join("\n"), /目录已作废/u);

  second.resolve("新目录");
  await secondFlight;
  assert.deepEqual(applied, ["新目录"]);
  assert.equal(statuses.at(-1), "ready");
  assert.equal(controller.hasCurrentFlight("workspace-a", 2), false);
});

test("目录水合控制器：旧代失败不改当前状态，当前代失败标记 error 并清理 flight", async () => {
  let version = 10;
  const stale = createDeferred<string>();
  const current = createDeferred<string>();
  const failing = createDeferred<string>();
  const applied: string[] = [];
  const statuses: Array<{ key: string; status: CatalogHydrationStatus }> = [];
  const errors: string[] = [];
  const warns: string[] = [];
  const controller = createCatalogHydrationController<string>({
    readVersion: () => version,
    logger: { warn: (message) => warns.push(message) },
  });
  const start = (key: string, promise: Promise<string>) =>
    controller.start({
      workspaceKey: key,
      version,
      hydrate: () => promise,
      apply: (result) => applied.push(result),
      setStatus: (status) => statuses.push({ key, status }),
      onError: (error) => errors.push((error as Error).message),
    });

  const staleFlight = start("workspace-b", stale.promise);
  version = 11;
  const currentFlight = start("workspace-b", current.promise);
  stale.reject(new Error("旧代超时"));
  await staleFlight;
  assert.deepEqual(errors, []);
  assert.equal(controller.hasCurrentFlight("workspace-b", 11), true);
  assert.equal(statuses.at(-1)?.status, "loading");
  current.resolve("新代完成");
  await currentFlight;
  assert.deepEqual(applied, ["新代完成"]);
  assert.equal(statuses.at(-1)?.status, "ready");

  const failingFlight = start("workspace-c", failing.promise);
  failing.reject(new Error("当前代失败"));
  await failingFlight;
  assert.deepEqual(errors, ["当前代失败"]);
  assert.equal(statuses.at(-1)?.key, "workspace-c");
  assert.equal(statuses.at(-1)?.status, "error");
  assert.equal(controller.hasCurrentFlight("workspace-c", 11), false);
  assert.ok(warns.some((message) => message.includes("当前代失败")));
});

test("目录水合控制器：同代多调用者共享请求并分别收到成功与失败回调", async () => {
  const version = 1;
  const success = createDeferred<string>();
  let hydrateCalls = 0;
  const appliedA: string[] = [];
  const appliedB: string[] = [];
  const statusesA: CatalogHydrationStatus[] = [];
  const statusesB: CatalogHydrationStatus[] = [];
  const controller = createCatalogHydrationController<string>({
    readVersion: () => version,
    logger: { warn: () => {} },
  });
  const first = controller.start({
    workspaceKey: "workspace-shared",
    version,
    hydrate: () => {
      hydrateCalls += 1;
      return success.promise;
    },
    apply: (result) => appliedA.push(result),
    setStatus: (status) => statusesA.push(status),
  });
  const second = controller.start({
    workspaceKey: "workspace-shared",
    version,
    hydrate: () => {
      hydrateCalls += 1;
      return Promise.resolve("should-not-run");
    },
    apply: (result) => appliedB.push(result),
    setStatus: (status) => statusesB.push(status),
  });
  assert.equal(first, second, "同代调用继续共享同一个在飞 Promise");
  assert.equal(hydrateCalls, 1, "后续调用者不得重复发起 hydrate");
  success.resolve("共享目录");
  await first;
  assert.deepEqual(appliedA, ["共享目录"]);
  assert.deepEqual(appliedB, ["共享目录"]);
  assert.deepEqual(statusesA, ["loading", "ready"]);
  assert.deepEqual(statusesB, ["loading", "ready"]);

  const failure = createDeferred<string>();
  const errorsA: string[] = [];
  const errorsB: string[] = [];
  const failStatusesA: CatalogHydrationStatus[] = [];
  const failStatusesB: CatalogHydrationStatus[] = [];
  const failingFirst = controller.start({
    workspaceKey: "workspace-shared-failure",
    version,
    hydrate: () => failure.promise,
    apply: () => assert.fail("失败不得调用 apply"),
    setStatus: (status) => failStatusesA.push(status),
    onError: (error) => errorsA.push((error as Error).message),
  });
  const failingSecond = controller.start({
    workspaceKey: "workspace-shared-failure",
    version,
    hydrate: () => Promise.resolve("unused"),
    apply: () => assert.fail("失败不得调用 apply"),
    setStatus: (status) => failStatusesB.push(status),
    onError: (error) => errorsB.push((error as Error).message),
  });
  assert.equal(failingFirst, failingSecond);
  failure.reject(new Error("共享目录失败"));
  await failingFirst;
  assert.deepEqual(errorsA, ["共享目录失败"]);
  assert.deepEqual(errorsB, ["共享目录失败"]);
  assert.deepEqual(failStatusesA, ["loading", "error"]);
  assert.deepEqual(failStatusesB, ["loading", "error"]);
});

test("目录水合控制器：首个调用者回调抛错不阻断其他调用者收到终态", async () => {
  const version = 1;
  const deferred = createDeferred<string>();
  const warns: string[] = [];
  const appliedB: string[] = [];
  const appliedC: string[] = [];
  const statusesA: CatalogHydrationStatus[] = [];
  const statusesB: CatalogHydrationStatus[] = [];
  const statusesC: CatalogHydrationStatus[] = [];
  const controller = createCatalogHydrationController<string>({
    readVersion: () => version,
    logger: { warn: (message) => warns.push(message) },
  });
  const first = controller.start({
    workspaceKey: "workspace-throwing-caller",
    version,
    hydrate: () => deferred.promise,
    apply: () => {
      throw new Error("首个调用者 apply 抛错");
    },
    setStatus: (status) => statusesA.push(status),
  });
  const second = controller.start({
    workspaceKey: "workspace-throwing-caller",
    version,
    hydrate: () => Promise.resolve("should-not-run"),
    apply: (result) => appliedB.push(result),
    setStatus: (status) => statusesB.push(status),
  });
  const third = controller.start({
    workspaceKey: "workspace-throwing-caller",
    version,
    hydrate: () => Promise.resolve("should-not-run"),
    apply: (result) => appliedC.push(result),
    setStatus: (status) => statusesC.push(status),
  });
  assert.equal(first, second);
  assert.equal(second, third);

  deferred.resolve("共享目录");
  await first;

  assert.deepEqual(appliedB, ["共享目录"]);
  assert.deepEqual(appliedC, ["共享目录"]);
  assert.deepEqual(statusesA, ["loading", "error"]);
  assert.deepEqual(statusesB, ["loading", "ready"]);
  assert.deepEqual(statusesC, ["loading", "ready"]);
  assert.ok(warns.some((message) => message.includes("首个调用者 apply 抛错")));
});

test("目录水合控制器：loading 状态回调抛错不阻断水合，已结算入口为晚到调用者补发终态", async () => {
  const version = 1;
  const deferred = createDeferred<string>();
  const warns: string[] = [];
  const applied: string[] = [];
  const statuses: CatalogHydrationStatus[] = [];
  let hydrateCalls = 0;
  let late: Promise<void> | undefined;
  const controller = createCatalogHydrationController<string>({
    readVersion: () => version,
    logger: { warn: (message) => warns.push(message) },
  });
  const first = controller.start({
    workspaceKey: "workspace-loading-throw",
    version,
    hydrate: () => {
      hydrateCalls += 1;
      return deferred.promise;
    },
    apply: (result) => {
      applied.push(result);
      // 在通知循环尚未结束、flight 尚未在 finally 删除时同步加入同代调用者。
      late ??= controller.start({
        workspaceKey: "workspace-loading-throw",
        version,
        hydrate: () => {
          hydrateCalls += 1;
          return Promise.resolve("should-not-run");
        },
        apply: (lateResult) => applied.push(lateResult),
        setStatus: (status) => statuses.push(status),
      });
    },
    setStatus: (status) => {
      if (status === "loading") throw new Error("loading 回调抛错");
      statuses.push(status);
    },
  });
  assert.equal(hydrateCalls, 1);
  deferred.resolve("加载完成");
  await first;
  await late;

  assert.equal(hydrateCalls, 1);
  assert.deepEqual(applied, ["加载完成", "加载完成"]);
  assert.equal(statuses.includes("ready"), true);
  assert.ok(warns.some((message) => message.includes("loading 回调抛错")));
});

test("目录水合控制器：hydrate 同步抛错也按失败终态结算", async () => {
  const statuses: CatalogHydrationStatus[] = [];
  const errors: string[] = [];
  const controller = createCatalogHydrationController<string>({
    readVersion: () => 1,
    logger: { warn: () => {} },
  });

  await controller.start({
    workspaceKey: "workspace-sync-throw",
    version: 1,
    hydrate: () => {
      throw new Error("同步水合异常");
    },
    apply: () => assert.fail("同步抛错不得调用 apply"),
    setStatus: (status) => statuses.push(status),
    onError: (error) => errors.push((error as Error).message),
  });

  assert.deepEqual(statuses, ["loading", "error"]);
  assert.deepEqual(errors, ["同步水合异常"]);
});

test("目录水合控制器：旧代结算窗口内的同版本调用者收到 error 且不应用旧结果", async () => {
  let version = 1;
  let resolveOld!: (value: string) => void;
  let latePromise: Promise<void> | undefined;
  let oldApplies = 0;
  let lateApplies = 0;
  const lateStatuses: CatalogHydrationStatus[] = [];
  const controller = createCatalogHydrationController<string>({
    readVersion: () => version,
    logger: {
      info: (message) => {
        if (message.includes("丢弃旧代读取结果") && !latePromise) {
          latePromise = controller.start({
            workspaceKey: "workspace-stale-window",
            version: 1,
            hydrate: () => Promise.resolve("should-not-run"),
            apply: () => {
              lateApplies += 1;
            },
            setStatus: (status) => lateStatuses.push(status),
          });
        }
      },
    },
  });

  const oldFlight = controller.start({
    workspaceKey: "workspace-stale-window",
    version: 1,
    hydrate: () => new Promise<string>((resolve) => (resolveOld = resolve)),
    apply: () => {
      oldApplies += 1;
    },
    setStatus: () => {},
  });
  version = 2;
  resolveOld("old catalog");
  await oldFlight;
  assert.ok(latePromise);
  await latePromise;

  assert.equal(oldApplies, 0);
  assert.equal(lateApplies, 0);
  assert.deepEqual(lateStatuses, ["error"]);
});
