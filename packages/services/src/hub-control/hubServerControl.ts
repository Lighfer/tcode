import { release } from "node:os";
import { join } from "node:path";
import { Emitter } from "@tcode/rpc";
import { TCODE_VERSION } from "@tcode/shared";
import {
  HubClientControlSupervisor,
  HUB_MANAGED_PROVIDER_CONFIG_FILE_NAME,
} from "@tcode/provider-node";
import type { IHubMessagesService } from "./hubMessages.js";

/** 服务端拥有控制通道，普通浏览器与多 RPC attachment 仅订阅同一收件箱。 */
export function createHubServerControl(options: {
  configRoot: string;
  resolveEndpointOrigin: () => string | Promise<string>;
  request: typeof fetch;
}) {
  const changed = new Emitter<void>();
  const supervisor = new HubClientControlSupervisor({
    ...options,
    managedFilePath: join(options.configRoot, HUB_MANAGED_PROVIDER_CONFIG_FILE_NAME),
    metadata: {
      platform:
        process.platform === "win32" || process.platform === "darwin" ? process.platform : "linux",
      osVersion: release().slice(0, 64),
      architecture: process.arch,
      appVersion: TCODE_VERSION,
    },
  });
  const unsubscribe = supervisor.onDidChangeInbox(() => changed.fire());
  const service: IHubMessagesService = {
    getEndpointOrigin: async () => options.resolveEndpointOrigin(),
    getInbox: () => supervisor.getInbox(),
    markRead: async (id) => {
      if (/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u.test(id)) await supervisor.markRead(id);
    },
    onDidChange: changed.event,
  };
  return {
    service,
    start: () => supervisor.start(),
    dispose() {
      unsubscribe();
      changed.dispose();
      supervisor.dispose();
    },
    async disposeAndWait() {
      unsubscribe();
      changed.dispose();
      await supervisor.disposeAndWait();
    },
  };
}
