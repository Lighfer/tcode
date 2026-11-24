import {
  ChannelClient,
  ChannelServer,
  MessagePortProtocol,
  ProxyChannel,
  type Emitter,
  type IDisposable,
  type MessagePortLike,
} from "@tcode/rpc";
import {
  EXTENSION_HOST_CHANNEL,
  EXTENSION_WINDOW_CHANNEL,
  applyContributionMessage,
  contributionMessageSchema,
  type ContributionSnapshot,
  type ExtensionHostStatus,
  type ExtensionLogEntry,
  type ExtensionLogsSnapshot,
  type IExtensionHostChannel,
  type MainToExtensionWindowMessage,
} from "@tcode/shared/extension-host";
import type { ServiceLogger } from "#src/logger/serviceLogger.js";
import {
  createCapabilityGateway,
  type CapabilityGrantFacts,
} from "#src/extensions/capabilityGateway.js";
import type { ExtensionsContributionsMessage } from "#src/extensions/contract.js";

export interface ExtensionHostConnection {
  gen: number;
  protocol: MessagePortProtocol;
  server: ChannelServer;
  client: ChannelClient;
  host: IExtensionHostChannel;
  subscription: IDisposable;
}

export interface HostConnectionManagerDeps {
  logger: ServiceLogger;
  handlers: Parameters<typeof createCapabilityGateway>[0];
  grantFacts: CapabilityGrantFacts;
  contributions: Emitter<ExtensionsContributionsMessage>;
  hostStatus: Emitter<ExtensionHostStatus>;
  logs: Emitter<ExtensionLogEntry[]>;
  logRequests: Map<
    string,
    { resolve(snapshot: ExtensionLogsSnapshot): void; reject(error: Error): void }
  >;
  isDisposed(): boolean;
  onBeforeDetach(): void;
  onAttached(gen: number, host: IExtensionHostChannel): void;
  pushDeclarations(): Promise<void>;
  enqueueStatic(label: string, task: () => Promise<void>): Promise<void>;
}

/** 管理 Window Host 与 Extension Host 子进程之间的 MessagePort 连接、贡献快照及状态通道。 */
export function createHostConnectionManager(deps: HostConnectionManagerDeps) {
  let status: ExtensionHostStatus = { state: "starting", gen: 0 };
  let snapshot: ContributionSnapshot | null = null;
  let connection: ExtensionHostConnection | null = null;

  const detach = (reason: string) => {
    const current = connection;
    if (!current) return;
    connection = null;
    deps.onBeforeDetach();
    current.subscription.dispose();
    current.server.dispose();
    current.client.dispose();
    current.protocol.disconnect();
    deps.logger.info(undefined, `extension host detached gen=${current.gen} (${reason})`);
    if (snapshot) {
      snapshot = null;
      deps.contributions.fire({ kind: "detached" });
    }
  };

  const attach = (gen: number, port: MessagePortLike, onClose: (listener: () => void) => void) => {
    detach(`replaced by gen=${gen}`);
    const protocol = new MessagePortProtocol(port);
    const server = new ChannelServer(protocol, "extension-window");
    server.registerChannel(
      EXTENSION_WINDOW_CHANNEL,
      ProxyChannel.fromService(
        createCapabilityGateway(deps.handlers, deps.grantFacts, deps.logger, gen),
      ),
    );
    const client = new ChannelClient(protocol);
    const host = ProxyChannel.toService<IExtensionHostChannel>(
      client.getChannel(EXTENSION_HOST_CHANNEL),
    );
    const subscription = host.onDynamicContributions(undefined)((raw) => {
      if (connection?.gen !== gen) return;
      const parsed = contributionMessageSchema.safeParse(raw);
      if (!parsed.success) {
        deps.logger.warn(undefined, `dropped an invalid contribution message gen=${gen}`);
        return;
      }
      const next = applyContributionMessage(snapshot, parsed.data);
      if (!next) {
        deps.logger.debug(undefined, `dropped a stale contribution message gen=${gen}`);
        return;
      }
      snapshot = next;
      if (parsed.data.kind === "snapshot") {
        deps.logger.info(
          undefined,
          `contributions snapshot gen=${next.gen} rev=${next.rev} extensions=${next.extensions.length}`,
        );
      }
      deps.contributions.fire(parsed.data);
    });
    connection = { gen, protocol, server, client, host, subscription };
    deps.onAttached(gen, host);
    onClose(() => {
      if (connection?.protocol === protocol) detach(`port closed gen=${gen}`);
    });
    deps.logger.info(undefined, `extension host paired gen=${gen}`);
    void deps.enqueueStatic("push extension declarations", deps.pushDeclarations);
  };

  return {
    getConnection: () => connection,
    getStatus: () => status,
    getSnapshot: () => snapshot,
    detach,
    receiveControl(
      message: MainToExtensionWindowMessage,
      port?: { port: MessagePortLike; onClose(listener: () => void): void },
    ) {
      if (deps.isDisposed()) return;
      if (message.type === "extension-host/logs") {
        deps.logs.fire(message.entries);
        return;
      }
      if (message.type === "extension-host/logs-snapshot") {
        const request = deps.logRequests.get(message.requestId);
        if (!request) return;
        deps.logRequests.delete(message.requestId);
        request.resolve({ entries: message.entries, lastSeq: message.lastSeq });
        return;
      }
      if (message.type === "extension-host/status") {
        status = message.status;
        if (message.status.state !== "running") detach(`status ${message.status.state}`);
        deps.hostStatus.fire(status);
        return;
      }
      if (!port) {
        deps.logger.warn(
          undefined,
          `extension host pair message without a port gen=${message.gen}`,
        );
        return;
      }
      attach(message.gen, port.port, port.onClose);
    },
  };
}
