import assert from "node:assert/strict";
import { mock, describe, it } from "node:test";
import { startShareGc } from "../src/share/shareLifecycle.js";
import type { ShareFiles } from "../src/share/shareFiles.js";
import type { ShareStore } from "../src/store/shares.js";

/** 等定时清理的异步链走完；清理函数在启动时同步触发，一个宏任务之后其 Promise 链已经结算。 */
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 20));

describe("分享定时清理", () => {
  it("清理失败只记录日志，不产生未处理的 Promise 拒绝，进程继续运行", async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => {
      unhandled.push(reason);
    };
    process.on("unhandledRejection", onUnhandled);
    const logged = mock.method(console, "error", () => {});
    const failingStore = {
      listExpiredIds() {
        throw new Error("数据库读取失败：磁盘故障");
      },
    } as unknown as ShareStore;

    let stop: (() => void) | undefined;
    try {
      stop = startShareGc(failingStore, {} as ShareFiles);
      await settle();

      assert.deepEqual(unhandled, []);
      assert.equal(logged.mock.callCount(), 1);
      const line = String(logged.mock.calls[0]!.arguments[0]);
      assert.match(line, /定期清理过期分享失败/u);
      assert.match(line, /数据库读取失败：磁盘故障/u);
    } finally {
      stop?.();
      logged.mock.restore();
      process.off("unhandledRejection", onUnhandled);
    }
  });

  it("清理到过期分享时记录数量", async () => {
    const info = mock.method(console, "log", () => {});
    const removed: string[] = [];
    const store = {
      listExpiredIds: () => ["share-a", "share-b"],
      delete: (id: string) => {
        removed.push(id);
        return true;
      },
    } as unknown as ShareStore;
    const files = { remove: async () => {} } as unknown as ShareFiles;

    let stop: (() => void) | undefined;
    try {
      stop = startShareGc(store, files);
      await settle();

      assert.deepEqual(removed, ["share-a", "share-b"]);
      assert.ok(
        info.mock.calls.some((call) => /已清理 2 个过期分享/u.test(String(call.arguments[0]))),
      );
    } finally {
      stop?.();
      info.mock.restore();
    }
  });
});
