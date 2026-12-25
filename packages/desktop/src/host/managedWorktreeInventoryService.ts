import { Event } from "@tcode/rpc";
import type { IServiceAccessor } from "@tcode/services";
import { MANAGED_WORKTREE_UNSUPPORTED_DEVICE_ERROR } from "@tcode/shared";

type ManagedWorktreeInventoryService = NonNullable<
  IServiceAccessor["managedWorktreeInventoryService"]
>;

function unsupportedError(): Error {
  return new Error(MANAGED_WORKTREE_UNSUPPORTED_DEVICE_ERROR);
}

/**
 * 旧远端 Host（握手未声明 managedWorktrees 能力）没有 inventory 频道时使用。
 * 所有读取与写入都明确返回设备不支持，订阅为空，避免把请求误落到本机 inventory。
 */
export function createUnsupportedManagedWorktreeInventoryService(): ManagedWorktreeInventoryService {
  return {
    async listWorktrees() {
      throw unsupportedError();
    },
    async measureWorktree() {
      throw unsupportedError();
    },
    async removeWorktree() {
      throw unsupportedError();
    },
    async pruneWorktrees() {
      throw unsupportedError();
    },
    onDidChangeWorktrees: Event.None,
  };
}

/**
 * 远端 workspace 的 inventory 只能来自该连接自己的服务；旧端缺少频道时返回固定降级实现。
 */
export function resolveRemoteManagedWorktreeInventoryService(
  connectionServices: Pick<IServiceAccessor, "managedWorktreeInventoryService">,
): ManagedWorktreeInventoryService {
  return (
    connectionServices.managedWorktreeInventoryService ??
    createUnsupportedManagedWorktreeInventoryService()
  );
}
