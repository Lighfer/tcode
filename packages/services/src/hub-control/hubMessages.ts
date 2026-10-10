import type { Event } from "@tcode/rpc";
import { ServiceChannels, type HubMessageInboxEntry } from "@tcode/shared";
import { createServiceDescriptor } from "../descriptors.js";

/** 接收和下载事实由 Environment 所有者写入，RPC 只提供收件箱投影及已读动作。 */
export interface IHubMessagesService {
  getInbox(): Promise<readonly HubMessageInboxEntry[]>;
  getEndpointOrigin(): Promise<string | undefined>;
  markRead(id: string): Promise<void>;
  onDidChange: Event<void>;
}
export const IHubMessagesService = createServiceDescriptor<IHubMessagesService>(
  ServiceChannels.HubMessages,
);
