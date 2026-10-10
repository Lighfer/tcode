import { randomUUID } from "node:crypto";
import { Emitter } from "@tcode/rpc";
import { HostMessageTypes, HostResponseTypes, type HubMessageInboxEntry } from "@tcode/shared";
import type { IHubMessagesService } from "@tcode/services";

type Result = {
  type: typeof HostMessageTypes.HubMessageInboxResult;
  requestId: string;
  messages: readonly HubMessageInboxEntry[];
  endpointOrigin?: string;
};
/** 手机 attachment 与桌面窗口复用 Main 收件箱，不在 Host 创建下载或第二份确认记录。 */
export function createHubMessageMainBridge(options: { postToMain: (message: unknown) => void }) {
  const changed = new Emitter<void>();
  const pending = new Map<
    string,
    {
      resolve: (messages: readonly HubMessageInboxEntry[]) => void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();
  let disposed = false;
  let endpointOrigin: string | undefined;
  const request = (
    action: "get" | "mark-read",
    id?: string,
  ): Promise<readonly HubMessageInboxEntry[]> => {
    if (disposed) return Promise.resolve([]);
    const requestId = randomUUID();
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        pending.delete(requestId);
        resolve([]);
      }, 5000);
      timer.unref?.();
      pending.set(requestId, { resolve, timer });
      try {
        options.postToMain({
          type: HostResponseTypes.HubMessageInboxRequest,
          requestId,
          action,
          ...(id ? { id } : {}),
        });
      } catch {
        clearTimeout(timer);
        pending.delete(requestId);
        resolve([]);
      }
    });
  };
  const service: IHubMessagesService = {
    getEndpointOrigin: async () => {
      await request("get");
      return endpointOrigin;
    },
    getInbox: () => request("get"),
    markRead: async (id) => {
      if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u.test(id)) return;
      await request("mark-read", id);
    },
    onDidChange: changed.event,
  };
  return {
    ...service,
    handle(message: Result | { type: typeof HostMessageTypes.HubMessageInboxChanged }): void {
      if (disposed) return;
      if (message.type === HostMessageTypes.HubMessageInboxChanged) {
        changed.fire();
        return;
      }
      const item = pending.get(message.requestId);
      if (!item) return;
      endpointOrigin = message.endpointOrigin;
      clearTimeout(item.timer);
      pending.delete(message.requestId);
      item.resolve(message.messages);
    },
    dispose(): void {
      disposed = true;
      for (const item of pending.values()) {
        clearTimeout(item.timer);
        item.resolve([]);
      }
      pending.clear();
      changed.dispose();
    },
  };
}
