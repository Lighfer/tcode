import assert from "node:assert/strict";
import { test } from "node:test";
import { SessionLifecycleController } from "./controller.js";
import type { SessionLifecycleHost } from "./contract.js";

const SESSION = "session-1";

function createHost(options: { failValidation?: Error } = {}) {
  const runtimes = new Set<string>();
  const log = {
    activations: 0,
    releases: [] as Array<{ initializationFailed: boolean | undefined }>,
    validations: 0,
  };
  const host: SessionLifecycleHost = {
    exists: async () => true,
    hasRuntime: (sessionId) => runtimes.has(sessionId),
    validateActivation: async () => {
      log.validations++;
      if (options.failValidation) throw options.failValidation;
    },
    activate: async (sessionId) => {
      log.activations++;
      runtimes.add(sessionId);
    },
    assertCanStop: () => undefined,
    release: async (sessionId, initializationFailed) => {
      log.releases.push({ initializationFailed });
      runtimes.delete(sessionId);
    },
  };
  return { host, log, runtimes };
}

/**
 * 前 failures 次抛错，之后成功（成功时与真实释放一样移除运行时）；同时统计调用次数。
 * 这是 dispose 传入的“自定义释放动作”，用来区别于宿主的默认释放。
 */
function createFailingRelease(
  runtimes: Set<string>,
  failures: number,
  message = "taskkill failed pid=42 attempts=3",
) {
  const state = { calls: 0 };
  const release = async () => {
    state.calls++;
    if (state.calls <= failures) throw new Error(message);
    runtimes.delete(SESSION);
  };
  return { release, state };
}

async function leaveFaulted(
  controller: SessionLifecycleController,
  release: () => Promise<void>,
): Promise<void> {
  await controller.ensureReady(SESSION);
  await assert.rejects(controller.dispose(SESSION, release), /taskkill failed pid=42/);
  assert.equal(controller.getState(SESSION).state, "faulted");
}

test("关闭失败后再次打开先原样重试失败的释放，再激活新实例", async () => {
  const { host, log, runtimes } = createHost();
  const controller = new SessionLifecycleController(host);
  const failing = createFailingRelease(runtimes, 1);
  await leaveFaulted(controller, failing.release);

  await controller.ensureReady(SESSION);

  assert.equal(failing.state.calls, 2, "应重试同一个失败的释放动作");
  assert.deepEqual(log.releases, [], "不应改用宿主的默认释放（语义可能不同）");
  assert.equal(log.activations, 2);
  assert.equal(controller.getState(SESSION).state, "ready");
});

test("重试仍失败时以真实关闭错误拒绝，保持 faulted，下次打开继续重试", async () => {
  const { host, log, runtimes } = createHost();
  const controller = new SessionLifecycleController(host);
  const failing = createFailingRelease(runtimes, 2);
  await leaveFaulted(controller, failing.release);

  await assert.rejects(controller.ensureReady(SESSION), /taskkill failed pid=42 attempts=3/);
  assert.equal(controller.getState(SESSION).state, "faulted");
  assert.match(controller.getState(SESSION).lastError?.message ?? "", /taskkill failed pid=42/);
  assert.equal(log.activations, 1, "关闭未完成时不能激活新实例");

  await controller.ensureReady(SESSION);

  assert.equal(failing.state.calls, 3);
  assert.equal(log.activations, 2);
  assert.equal(controller.getState(SESSION).state, "ready");
});

test("并发打开共享同一次重试，只激活一个新实例", async () => {
  const { host, log, runtimes } = createHost();
  const controller = new SessionLifecycleController(host);
  const failing = createFailingRelease(runtimes, 1);
  await leaveFaulted(controller, failing.release);

  await Promise.all([controller.ensureReady(SESSION), controller.ensureReady(SESSION)]);

  assert.equal(failing.state.calls, 2);
  assert.equal(log.activations, 2);
});

test("workspace 预检失败时不触发任何释放副作用", async () => {
  const { host, log, runtimes } = createHost();
  const controller = new SessionLifecycleController(host);
  const failing = createFailingRelease(runtimes, 1);
  await leaveFaulted(controller, failing.release);
  // 预检在释放之前执行：换成会失败的预检后再次打开。
  const failure = new Error("project.session-lineage-invalid");
  host.validateActivation = async () => {
    log.validations++;
    throw failure;
  };

  await assert.rejects(
    controller.ensureReady(SESSION, undefined),
    /project.session-lineage-invalid/,
  );

  assert.equal(failing.state.calls, 1, "预检失败不应重试关闭");
  assert.equal(controller.getState(SESSION).state, "faulted");
});

test("restart 在 faulted 时同样先重试保留的释放动作", async () => {
  const { host, log, runtimes } = createHost();
  const controller = new SessionLifecycleController(host);
  const failing = createFailingRelease(runtimes, 1);
  await leaveFaulted(controller, failing.release);

  await controller.restart(SESSION);

  assert.equal(failing.state.calls, 2);
  assert.deepEqual(log.releases, []);
  assert.equal(log.activations, 2);
  assert.equal(controller.getState(SESSION).state, "ready");
});

test("显式关闭仍可用新的释放动作结算 faulted，之后打开不再重试旧动作", async () => {
  const { host, log, runtimes } = createHost();
  const controller = new SessionLifecycleController(host);
  const failing = createFailingRelease(runtimes, 1);
  await leaveFaulted(controller, failing.release);

  await controller.dispose(SESSION, async () => {
    log.releases.push({ initializationFailed: false });
    runtimes.delete(SESSION);
  });
  assert.equal(controller.getState(SESSION).state, "unloaded");

  await controller.ensureReady(SESSION);

  assert.equal(failing.state.calls, 1, "旧的失败动作已被新的关闭取代");
  assert.equal(log.activations, 2);
});

test("初始化失败后清理也失败时，重试沿用初始化失败的释放语义", async () => {
  const { host, log } = createHost();
  const controller = new SessionLifecycleController(host);
  let failNextRelease = true;
  host.release = async (sessionId, initializationFailed) => {
    log.releases.push({ initializationFailed });
    if (failNextRelease) {
      failNextRelease = false;
      throw new Error("taskkill failed pid=42");
    }
  };
  await assert.rejects(
    controller.initialize(SESSION, async () => {
      throw new Error("MCP 初始化失败");
    }),
    /MCP 初始化失败/,
  );
  assert.equal(controller.getState(SESSION).state, "faulted");

  await controller.ensureReady(SESSION);

  assert.deepEqual(log.releases, [{ initializationFailed: true }, { initializationFailed: true }]);
  assert.equal(controller.getState(SESSION).state, "ready");
});
