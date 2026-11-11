import type { SpawnOptions } from "node:child_process";
import type { TCodeToolExecResource } from "@tcode/shared";
import type { WindowsJobObjectController } from "../mcp/windows-job-object.js";
import type { NetworkEgressEnvPolicy } from "../network/subprocess-env.js";
import type { ResolvedSpawnCommand } from "./execution-command.js";
import type {
  BackgroundExecutionSnapshot,
  BackgroundExecutionStartResult,
  ExecutionResult,
  ExecutionRunOptions,
  ExecutionShellDialect,
  Logger,
} from "@tcode/contracts";

export interface ExitState {
  code?: number;
  signal?: string;
  error?: Error;
}

export interface BackgroundTaskRecord extends BackgroundExecutionSnapshot {
  sessionId?: string;
  isBash: boolean;
  legacyOutputEncoding: string | null;
  completion: Promise<BackgroundExecutionSnapshot>;
  controller: AbortController;
  externalAbort?: () => void;
  resolveCompletion: (snapshot: BackgroundExecutionSnapshot) => void;
}

export interface ExecutionOutputPaths {
  outputPath?: string;
  stderrPersistedOutputPath?: string;
  stdoutPersistedOutputPath?: string;
}

export interface InternalExecutionRunOptions extends ExecutionRunOptions {
  onOutputEncodingResolved?: (encoding: string | null) => void;
  /** Bash 移交时停止前台预览并重启文件 watchdog；不复制进程或输出。 */
  bashLifecycle?: {
    isBackgrounded: () => boolean;
    onBackgrounded?: () => void;
    onExit?: () => void;
  };
  onPersistedLimit?: () => void;
  sharePersistedOutputLimitAcrossStreams?: boolean;
  shouldStopOnPersistedLimit?: () => boolean;
  shouldRetainExecutionAfterRootExit?: () => boolean;
}

export type BashBackgroundLifecycleMode = "explicit" | "auto_on_timeout";

export type BashBackgroundLifecycleResult =
  | {
      kind: "foreground";
      result: ExecutionResult;
    }
  | {
      kind: "backgrounded";
      task: BackgroundExecutionStartResult;
    };

export interface PreparedChildSpawn {
  command: ResolvedSpawnCommand;
  cwdDialect: ExecutionShellDialect;
  cwdFilePath?: string;
  spawnOptions: SpawnOptions;
}

export interface ActiveExecutionRecord {
  completion: Promise<void>;
  resolveCompletion: () => void;
  stop: (reason: StopReason) => void;
}

export interface NodeExecutionAdapterOptions {
  /**
   * 系统编码探测、进程树托管与 Bash 输出上限看守共用的日志端口。
   * 只记录 pid、字节数、路径与错误原因；不透传系统 stderr、环境内容、命令与输出内容。
   */
  logger?: Pick<Logger, "warn" | "error">;
  onToolExecResource?: (sample: TCodeToolExecResource) => void;
  outputRootDir?: string;
  /** 每路写盘上限；Bash 合并输出文件未显式指定时使用 BASH_RUNTIME_OUTPUT_LIMIT_BYTES。 */
  maxPersistedOutputBytes?: number;
  /** Bash 输出文件大小的采样周期（毫秒），默认 1000；仅供测试缩短。 */
  outputWatchIntervalMs?: number;
  /** 残留看守在输出文件连续无增长多久后释放（毫秒），默认 10000；仅供测试缩短。 */
  residualOutputIdleReleaseMs?: number;
  network?: NetworkEgressEnvPolicy;
  platform?: NodeJS.Platform;
  processEnv?: NodeJS.ProcessEnv;
  progressIntervalMs?: number;
  progressTailBytes?: number;
  progressThresholdMs?: number;
  /**
   * Windows Bash 的进程树托管；默认把根进程挂入不带 KILL_ON_JOB_CLOSE 的 Job Object，
   * 返回 undefined 表示本次不托管（原生模块不可用等），取消时只剩 taskkill。
   * 仅供测试注入替身。
   */
  windowsJobObjectFactory?: (pid: number) => Promise<WindowsJobObjectController | undefined>;
}

export type OutputPersistenceMode = "none" | "on_truncate" | "always";

export type StopReason = "timeout" | "cancelled" | "output_limit";
