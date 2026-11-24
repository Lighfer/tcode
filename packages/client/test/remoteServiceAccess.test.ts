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

test("RemoteServiceAccess 仅在显式开启选项时暴露 managedWorktreeService 与 extensions 服务代理", () => {
  const disabledStub = createChannelClientStub();
  const disabledAccess = new RemoteServiceAccess(disabledStub.client as never);
  assert.equal(disabledAccess.managedWorktreeService, undefined);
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
  assert.ok(enabledStub.requestedChannels.includes(ServiceChannels.Extensions));
  assert.ok(enabledStub.requestedChannels.includes(ServiceChannels.ExtensionViews));
  assert.ok(enabledStub.requestedChannels.includes(ServiceChannels.ExtensionGrants));
});
