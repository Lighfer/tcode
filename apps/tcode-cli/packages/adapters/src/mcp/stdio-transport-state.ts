import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { ProcessTreeStdioClientTransport } from "./stdio-transport.js";
export function getStdioTransportPid(transport?: object): number | undefined {
  if (!(transport instanceof StdioClientTransport)) return undefined;
  const pid = transport.pid;
  return typeof pid === "number" && Number.isInteger(pid) && pid > 0 ? pid : undefined;
}

export function getStdioTransportExitInfo(transport?: object):
  | {
      exitCode: number | null;
      signal: NodeJS.Signals | null;
    }
  | undefined {
  return transport instanceof ProcessTreeStdioClientTransport ? transport.processExit : undefined;
}

export function isStdioTransportProcessAlive(transport?: object): boolean {
  return transport instanceof ProcessTreeStdioClientTransport && transport.processAlive;
}
