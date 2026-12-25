import assert from "node:assert/strict";
import test from "node:test";
import { MANAGED_WORKTREE_UNSUPPORTED_DEVICE_ERROR } from "@tcode/shared";
import {
  createUnsupportedManagedWorktreeInventoryService,
  resolveRemoteManagedWorktreeInventoryService,
} from "./managedWorktreeInventoryService.js";

test("旧远端 Host 的 inventory 降级实现以固定错误拒绝所有操作且不发布变化", async () => {
  const service = createUnsupportedManagedWorktreeInventoryService();
  const operations: Array<() => Promise<unknown>> = [
    () => service.listWorktrees(),
    () => service.measureWorktree({ path: "/srv/app" }),
    () => service.removeWorktree({ path: "/srv/app" }),
    () => service.pruneWorktrees({ sourceRoot: "/srv/app" }),
  ];
  for (const operation of operations) {
    await assert.rejects(
      operation(),
      (error: unknown) =>
        error instanceof Error && error.message === MANAGED_WORKTREE_UNSUPPORTED_DEVICE_ERROR,
    );
  }
  let notified = false;
  const subscription = service.onDidChangeWorktrees(() => {
    notified = true;
  });
  subscription.dispose();
  assert.equal(notified, false);
});

test("远端 inventory 只取连接自身服务，缺失时返回不支持实现而不回落本机", async () => {
  const remoteService = createUnsupportedManagedWorktreeInventoryService();
  assert.equal(
    resolveRemoteManagedWorktreeInventoryService({
      managedWorktreeInventoryService: remoteService,
    }),
    remoteService,
  );
  const fallback = resolveRemoteManagedWorktreeInventoryService({});
  await assert.rejects(
    fallback.listWorktrees(),
    (error: unknown) =>
      error instanceof Error && error.message === MANAGED_WORKTREE_UNSUPPORTED_DEVICE_ERROR,
  );
});
