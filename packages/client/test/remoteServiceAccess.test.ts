import assert from "node:assert/strict";
import test from "node:test";
import type { IChannel } from "@tcode/rpc";
import { ServiceChannels } from "@tcode/shared";
import { RemoteServiceAccess } from "../src/remoteServiceAccess.js";

function createChannelClientStub() {
  const requestedChannels: string[] = [];
  const client = {
    getChannel<T extends IChannel>(channelName: string): T {
      requestedChannels.push(channelName);
      return {
        call: async () => undefined,
        listen: () => () => undefined,
      } as unknown as T;
    },
  };
  return { client, requestedChannels };
}

test("同步代理按端口能力分别创建，旧端不请求任何同步新频道", () => {
  for (const options of [
    {},
    { userConfigSyncService: true },
    { userConfigSyncService: true, deviceSyncStateService: true },
  ]) {
    const { client, requestedChannels } = createChannelClientStub();
    const access = new RemoteServiceAccess(client as never, options);
    assert.equal(Boolean(access.userConfigSyncService), Boolean(options.userConfigSyncService));
    assert.equal(Boolean(access.deviceSyncStateService), Boolean(options.deviceSyncStateService));
    assert.equal(
      requestedChannels.includes(ServiceChannels.UserConfigSync),
      Boolean(options.userConfigSyncService),
    );
    assert.equal(
      requestedChannels.includes(ServiceChannels.DeviceSyncState),
      Boolean(options.deviceSyncStateService),
    );
  }
});

test("RemoteServiceAccess 仅在显式开启选项时暴露 managedWorktreeService 与 extensions 服务代理", () => {
  const disabledStub = createChannelClientStub();
  const disabledAccess = new RemoteServiceAccess(disabledStub.client as never);
  assert.equal(disabledAccess.managedWorktreeService, undefined);
  assert.equal(disabledAccess.managedWorktreeInventoryService, undefined);
  assert.equal(disabledAccess.extensionsService, undefined);
  assert.equal(disabledAccess.extensionViewsService, undefined);
  assert.equal(disabledAccess.extensionGrantsService, undefined);

  const enabledStub = createChannelClientStub();
  const enabledAccess = new RemoteServiceAccess(enabledStub.client as never, {
    managedWorktreeService: true,
    extensionsService: true,
  });
  assert.ok(enabledAccess.managedWorktreeService);
  assert.ok(enabledAccess.extensionsService);
  assert.ok(enabledAccess.extensionViewsService);
  assert.ok(enabledAccess.extensionGrantsService);
  assert.ok(enabledStub.requestedChannels.includes(ServiceChannels.ManagedWorktrees));
  assert.equal(enabledAccess.managedWorktreeInventoryService, undefined);
  assert.equal(
    enabledStub.requestedChannels.includes(ServiceChannels.ManagedWorktreeInventory),
    false,
  );
  assert.ok(enabledStub.requestedChannels.includes(ServiceChannels.Extensions));
  assert.ok(enabledStub.requestedChannels.includes(ServiceChannels.ExtensionViews));
  assert.ok(enabledStub.requestedChannels.includes(ServiceChannels.ExtensionGrants));
});

test("RemoteServiceAccess 仅在显式开启时创建设备级 worktree inventory 代理", () => {
  const stub = createChannelClientStub();
  const access = new RemoteServiceAccess(stub.client as never, {
    managedWorktreeInventoryService: true,
  });
  assert.ok(access.managedWorktreeInventoryService);
  assert.equal(access.managedWorktreeService, undefined);
  assert.ok(stub.requestedChannels.includes(ServiceChannels.ManagedWorktreeInventory));
  assert.equal(stub.requestedChannels.includes(ServiceChannels.ManagedWorktrees), false);
});
