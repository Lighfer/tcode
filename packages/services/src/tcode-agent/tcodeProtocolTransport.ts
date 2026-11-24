import type { Event, IDisposable } from "@tcode/rpc";
import type { TCodeProtocolMessage } from "@tcode/shared";

export type TCodeProtocolTransportKind = "stdio" | "websocket" | "memory";

export interface TCodeProtocolTransportClosedEvent {
  code?: number | null;
  signal?: NodeJS.Signals | null;
  reason?: string;
}

export interface TCodeProtocolTransport extends IDisposable {
  readonly kind: TCodeProtocolTransportKind;
  readonly onMessage: Event<TCodeProtocolMessage>;
  readonly onClose: Event<TCodeProtocolTransportClosedEvent>;
  send(message: TCodeProtocolMessage): Promise<void>;
  disposeAndWait?(options?: { deadlineAtMs?: number }): Promise<void>;
}
