import {
  StdioClientTransport,
  type StdioServerParameters,
} from "@modelcontextprotocol/client/stdio";
import type { JSONRPCMessage } from "@modelcontextprotocol/client";
import type { Logger } from "@tcode/contracts";
import type { ChildProcess } from "node:child_process";
import { terminateMcpStdioProcessTree } from "./process-tree.js";
import {
  attachProcessToWindowsJobObject,
  preloadWindowsJobObjectApi,
  type WindowsJobObjectController,
} from "./windows-job-object.js";

type SdkStdioDispose = (this: StdioClientTransport) => Promise<void>;

const sdkDispose = Object.getOwnPropertyDescriptor(StdioClientTransport.prototype, "_dispose")
  ?.value as SdkStdioDispose | undefined;

type StdioRequestMetaProvider = () => Promise<Record<string, unknown> | undefined>;

interface StdioProcessExitInfo {
  exitCode: number | null;
  exitedAt: number;
  signal: NodeJS.Signals | null;
  startedAt: number;
}

type ProcessTreeStdioServerParameters = StdioServerParameters & {
  /**
   * 官方 stdio MCP 的逐消息身份载荷提供器。它作为 spawn 参数的非执行字段保留，确保 SDK
   * 为 modern probe 克隆 sibling transport 时，`server/discover` 与正式 session 使用同一注入边界。
   */
  requestMetaProvider?: StdioRequestMetaProvider;
};

interface ProcessTreeStdioClientTransportOptions {
  /** Job Object 托管的降级与失败通过它记录；不传则不记录。 */
  logger?: Pick<Logger, "warn">;
  windowsJobObjectFactory?: (pid: number) => Promise<WindowsJobObjectController | undefined>;
}

/**
 * SDK 2.0 会为 stdio 版本探测创建一次性兄弟进程，但其私有回收钩子只终止直接子进程。
 * launcher/watchdog 派生的后代会因此变成孤儿；在同一个钩子里先回收整棵进程树，再让
 * SDK 清理 pipe 和读取缓冲区。原型上必须直接拥有 `_dispose`，SDK 才会把该 transport
 * 识别为可安全克隆的探测 transport。
 */
export class ProcessTreeStdioClientTransport extends StdioClientTransport {
  private childProcess?: ChildProcess;
  private lastProcessExit?: StdioProcessExitInfo;
  private readonly logger?: Pick<Logger, "warn">;
  private readonly requestMetaProvider?: StdioRequestMetaProvider;
  private readonly windowsJobObjectFactory: (
    pid: number,
  ) => Promise<WindowsJobObjectController | undefined>;
  /** 使用默认的原生实现时，spawn 之前需要先加载原生接口。 */
  private readonly preloadsJobObjectApi: boolean;
  private windowsJobObject?: WindowsJobObjectController;

  constructor(
    server: ProcessTreeStdioServerParameters,
    options: ProcessTreeStdioClientTransportOptions = {},
  ) {
    super(server);
    this.logger = options.logger;
    this.requestMetaProvider = server.requestMetaProvider;
    this.preloadsJobObjectApi = options.windowsJobObjectFactory === undefined;
    const attachOptions = options.logger ? { logger: options.logger } : {};
    this.windowsJobObjectFactory =
      options.windowsJobObjectFactory ??
      ((pid) => attachProcessToWindowsJobObject(pid, attachOptions));
  }

  /**
   * 结束并释放 Job Object：job 内的全部进程（包括 `taskkill /T` 追不到的后代）被一次结束，
   * 句柄随后关闭。只执行一次，之后即使再次调用也不会触碰已交出的句柄。
   * 两步各自失败都只记录，不阻断后续的 taskkill 回退与 SDK pipe 清理。
   */
  async terminateWindowsJobObject(): Promise<void> {
    const windowsJobObject = this.windowsJobObject;
    this.windowsJobObject = undefined;
    if (!windowsJobObject) return;
    try {
      windowsJobObject.terminate();
    } catch (error) {
      this.logger?.warn("MCP stdio Job Object 终止失败，继续使用 taskkill 回退", {
        error: error instanceof Error ? error.message : String(error),
        event: "mcp.stdio.job_object_terminate.failed",
        pid: this.pid,
      });
    }
    try {
      windowsJobObject.close();
    } catch (error) {
      this.logger?.warn("MCP stdio Job Object 句柄关闭失败", {
        error: error instanceof Error ? error.message : String(error),
        event: "mcp.stdio.job_object_close.failed",
        pid: this.pid,
      });
    }
  }

  /** SDK 探测 transport 回收（`_dispose`）里 taskkill 回退失败的记录入口；回收本身仍是 best effort。 */
  reportProbeTreeCleanupFailure(pid: number, error: unknown): void {
    this.logger?.warn("MCP stdio 探测进程树回收失败", {
      error: error instanceof Error ? error.message : String(error),
      event: "mcp.stdio.probe_process_tree_cleanup.failed",
      pid,
    });
  }

  override async send(message: JSONRPCMessage): Promise<void> {
    const requestMeta = await this.requestMetaProvider?.();
    await super.send(mergeRequestMeta(message, requestMeta));
  }

  override async start(): Promise<void> {
    const startedAt = Date.now();
    // 挂入发生在 spawn 之后；先加载原生接口，避免首次导入期间根进程已经创建出不在 job 内的后代。
    if (process.platform === "win32" && this.preloadsJobObjectApi) {
      await preloadWindowsJobObjectApi(this.logger);
    }
    await super.start();
    const child = (this as unknown as { _process?: ChildProcess })._process;
    if (!child) return;
    this.childProcess = child;
    const recordExit = (exitCode: number | null, signal: NodeJS.Signals | null): void => {
      this.lastProcessExit ??= {
        exitCode,
        exitedAt: Date.now(),
        signal,
        startedAt,
      };
    };
    if (child.exitCode !== null || child.signalCode !== null) {
      recordExit(child.exitCode, child.signalCode);
      return;
    }
    child.once("exit", recordExit);

    // staging 曾把 Job Object 接管和退出观测各自合入成两个同名 start()，导致 CLI
    // 构建直接报 Duplicate function implementation；这里合并两个职责，保留 Windows
    // 进程树托管和跨平台退出记录。
    if (process.platform !== "win32" || this.pid == null) return;
    try {
      this.windowsJobObject = await this.windowsJobObjectFactory(this.pid);
    } catch (error) {
      // 原生托管不可用时保留 taskkill 回退，不能让 MCP 建连因可选能力失败；降级要留下记录。
      this.windowsJobObject = undefined;
      this.logger?.warn("MCP stdio Job Object 托管失败，进程树回收回退到 taskkill", {
        error: error instanceof Error ? error.message : String(error),
        event: "mcp.stdio.job_object_attach.failed",
        pid: this.pid,
      });
    }
  }

  get processExit(): StdioProcessExitInfo | undefined {
    return this.lastProcessExit;
  }

  get processAlive(): boolean {
    return Boolean(
      this.childProcess &&
      this.childProcess.exitCode === null &&
      this.childProcess.signalCode === null,
    );
  }
}

function mergeRequestMeta(
  message: JSONRPCMessage,
  requestMeta: Record<string, unknown> | undefined,
): JSONRPCMessage {
  // JSON-RPC response 没有 method，不得给响应伪造 params。只修改 client 发出的请求与通知。
  if (!("method" in message) || !requestMeta || Object.keys(requestMeta).length === 0) {
    return message;
  }
  const params = isRecord(message.params) ? message.params : {};
  const existingMeta = isRecord(params._meta) ? params._meta : {};
  return {
    ...message,
    params: {
      ...params,
      // 宿主刚解析的官方身份载荷必须覆盖调用方残留值，避免旧凭证继续存活。
      _meta: { ...existingMeta, ...requestMeta },
    },
  } as JSONRPCMessage;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

Object.defineProperty(ProcessTreeStdioClientTransport.prototype, "_dispose", {
  configurable: true,
  async value(this: ProcessTreeStdioClientTransport): Promise<void> {
    const pid = this.pid;
    await this.terminateWindowsJobObject();
    if (typeof pid === "number" && Number.isInteger(pid) && pid > 0) {
      try {
        await terminateMcpStdioProcessTree(pid);
      } catch (error) {
        // SDK 的探测回收本来就是 best effort；仍需继续释放 pipe，避免协商永久卡住。
        this.reportProbeTreeCleanupFailure(pid, error);
      }
    }

    if (sdkDispose) {
      await sdkDispose.call(this);
      return;
    }
    await this.close();
  },
});
