import type { PresentationSurface } from "@tcode/core";
import type { ProviderEndpointRoutingPort } from "@tcode/contracts";
/** CLI进程入口持有退出期限；bootstrap仅编排资源清理，不自行决定进程终态。 */
export interface RunTCodeProtocolAgentOptions {
  lifecycle?: {
    readonly signal: AbortSignal;
    readonly deadlineAt: number | undefined;
    requestShutdown(error?: Error): void;
  };
  /** Desktop内部命令，只执行已有存储准备。 */
  prepareStorageOnly?: boolean;
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  input?: NodeJS.ReadableStream;
  output?: NodeJS.WritableStream;
  presentationSurface?: PresentationSurface;
  version?: string;
  providerEndpointRoutingPort?: ProviderEndpointRoutingPort;
}
