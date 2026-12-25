import { join } from "node:path";
import { access } from "node:fs/promises";
import {
  REMOTE_DEPLOY_PHASE_ERROR_CODES,
  isRemoteConnectionErrorCode,
  isRemoteDeployPhase,
  normalizeUnknownError,
  type RemoteConnectionErrorCode,
  type RemoteDeployPhase,
} from "@tcode/shared";
import type { StdioStream } from "@tcode/server/remote/backend.js";
import { quotePosixPathArg } from "@tcode/server/remote/posixShell.js";
import type { RemoteAssetNetworkPort } from "@tcode/server/remote/remoteAssetNetwork.js";

export const REMOTE_BASE = "~/.tcode/server";

export interface RemoteAssetDeployOptions {
  /** 取消当前连接初始化；共享 cache 仍可独立完成，但不得继续写入远端 staging。 */
  signal?: AbortSignal;
  releaseDir?: string | null;
  resolveReleaseDir?: (
    componentIds?: string[],
    options?: { forceRefresh?: boolean },
  ) => Promise<string | null>;
  resolveComponentSha256?: (componentId: string) => Promise<string | null>;
  remoteCdnBaseUrl?: string;
  remoteCdnBaseUrls?: string[];
  remoteCacheDir?: string;
  manifestRequestTimeoutMs?: number;
  remoteAssetNetwork?: RemoteAssetNetworkPort;
}

export interface DeployLoggers {
  log: (...args: unknown[]) => void;
  logWarn: (...args: unknown[]) => void;
  /** 当前部署阶段；由部署入口注入结构化日志回调时提供。 */
  getPhase?: () => RemoteDeployPhase;
  setPhase?: (phase: RemoteDeployPhase) => void;
}

/** 远端部署失败：保留公开错误码、发生阶段与底层原因，供 Host/Main 透传与日志展示。 */
export class RemoteDeployError extends Error {
  readonly code: RemoteConnectionErrorCode;
  readonly phase: RemoteDeployPhase;

  constructor(
    message: string,
    options: {
      phase: RemoteDeployPhase;
      code?: RemoteConnectionErrorCode;
      cause?: unknown;
    },
  ) {
    super(message, options.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = "RemoteDeployError";
    this.phase = options.phase;
    this.code = options.code ?? REMOTE_DEPLOY_PHASE_ERROR_CODES[options.phase];
  }
}

/** 为一次部署创建共享阶段日志器；阶段变化通过 onPhase 同步给结构化日志上下文。 */
export function createDeployLoggers(params: {
  log: (...args: unknown[]) => void;
  logWarn: (...args: unknown[]) => void;
  onPhase?: (phase: RemoteDeployPhase) => void;
}): DeployLoggers {
  let currentPhase: RemoteDeployPhase = "preflight";
  return {
    log: params.log,
    logWarn: params.logWarn,
    getPhase: () => currentPhase,
    setPhase: (phase) => {
      if (currentPhase === phase) {
        return;
      }
      currentPhase = phase;
      params.onPhase?.(phase);
    },
  };
}

function getErrorRecordPhase(error: unknown): RemoteDeployPhase | undefined {
  if (!error || typeof error !== "object") {
    return undefined;
  }
  const record = error as { phase?: unknown; cause?: unknown };
  if (isRemoteDeployPhase(record.phase)) {
    return record.phase;
  }
  return record.cause !== undefined ? getErrorRecordPhase(record.cause) : undefined;
}

function getErrorRecordCode(error: unknown): RemoteConnectionErrorCode | undefined {
  if (!error || typeof error !== "object") {
    return undefined;
  }
  const record = error as { code?: unknown; cause?: unknown };
  if (isRemoteConnectionErrorCode(record.code)) {
    return record.code;
  }
  return record.cause !== undefined ? getErrorRecordCode(record.cause) : undefined;
}

/**
 * 把未分类失败归入当前阶段；已带阶段的内层错误原样保留。
 * 底层错误通过 cause 保留，消息不清空，便于共享归一化继续识别更具体的传输原因。
 */
export function wrapRemoteDeployError(error: unknown, phase: RemoteDeployPhase): unknown {
  if (getErrorRecordPhase(error)) {
    return error;
  }
  const code = getErrorRecordCode(error);
  const normalized = normalizeUnknownError(error);
  const message = normalized.message.trim() || `远端部署在 ${phase} 阶段失败`;
  return new RemoteDeployError(message, {
    phase,
    code: code ?? REMOTE_DEPLOY_PHASE_ERROR_CODES[phase],
    cause: error,
  });
}

/**
 * 在指定部署阶段执行任务：成功恢复原阶段，失败保留最具体的内层阶段并包装为 RemoteDeployError。
 */
export async function withRemoteDeployPhase<T>(
  loggers: DeployLoggers | undefined,
  phase: RemoteDeployPhase,
  task: () => Promise<T>,
): Promise<T> {
  const previousPhase = loggers?.getPhase?.();
  loggers?.setPhase?.(phase);
  try {
    const result = await task();
    if (previousPhase && loggers?.setPhase) {
      loggers.setPhase(previousPhase);
    }
    return result;
  } catch (error) {
    throw wrapRemoteDeployError(error, phase);
  }
}

export async function fileExists(...pathParts: string[]): Promise<boolean> {
  const fullPath = join(...pathParts);
  try {
    await access(fullPath);
    return true;
  } catch {
    return false;
  }
}

export async function resolveFirstExistingPath(candidates: string[]): Promise<string | null> {
  for (const candidate of candidates) {
    if (await fileExists(candidate)) {
      return candidate;
    }
  }
  return null;
}

export function formatOptionalValue(value?: string): string {
  return value && value.trim().length > 0 ? value : "<empty>";
}

export function formatOptionalValues(values?: string[]): string {
  const normalizedValues = values?.map((value) => value.trim()).filter((value) => value.length > 0);
  return normalizedValues && normalizedValues.length > 0 ? normalizedValues.join(", ") : "<empty>";
}

export function buildRemoteMoveCommand(sourcePath: string, targetPath: string): string {
  // 部分远端 shell 会把 mv 定义成 alias/function（例如 mv -i）。
  // 部署通过非交互 SSH exec 执行时，覆盖确认没人输入会卡死；这里用 command 绕过 alias/function，
  // 同时加 -f 明确强制覆盖，保证临时文件替换不会等待交互确认。
  return `command mv -f ${quotePosixPathArg(sourcePath)} ${quotePosixPathArg(targetPath)}`;
}

export function buildRemoteChmodExecutableCommand(filePath: string): string {
  // 和 mv 一样，chmod 也可能被远端 shell 自定义；用 command 确保调用真实命令。
  return `command chmod +x ${quotePosixPathArg(filePath)}`;
}

export function buildRemoteExecutableReplaceCommand(
  sourcePath: string,
  targetPath: string,
): string {
  return `${buildRemoteChmodExecutableCommand(sourcePath)} && ${buildRemoteMoveCommand(sourcePath, targetPath)}`;
}

export function createRemoteAssetPlaceholderError(
  platformArch: string,
  options: RemoteAssetDeployOptions,
  resourceLabel: string,
): Error {
  // 远端部署资源在生产态需要走 CDN + 本地缓存。
  // 如果这里仍然只报“本地文件缺失”，排障时会误判成打包漏文件；
  // 统一把错误指向配置（CDN 基址/缓存目录）和缓存内容，避免定位方向跑偏。
  return new Error(
    `[deploy] ${resourceLabel} missing for ${platformArch}. ` +
      `Development should read from mock-cdn/releases; production should download and cache remote assets from CDN ` +
      `(remoteCdnBaseUrl=${formatOptionalValue(options.remoteCdnBaseUrl)}, remoteCdnBaseUrls=${formatOptionalValues(options.remoteCdnBaseUrls)}, remoteCacheDir=${formatOptionalValue(options.remoteCacheDir)}).`,
  );
}

export function waitForClose(stream: StdioStream): Promise<void> {
  return new Promise((resolve, reject) => {
    let stderrText = "";
    stream.stderr.on("data", (chunk: Buffer | string) => {
      if (stderrText.length >= 2048) {
        return;
      }
      stderrText += chunk.toString();
    });

    stream.onClose((code) => {
      // 之前只等待 close 不校验退出码，远端命令失败会被当成成功继续执行。
      // 这会导致部署链路把失败写成“已完成”（甚至继续写 version），形成假成功状态。
      if (code !== 0) {
        const stderrSummary = stderrText.trim();
        const error = new Error(
          stderrSummary.length > 0
            ? `[deploy] remote command failed with exit code ${code}: ${stderrSummary}`
            : `[deploy] remote command failed with exit code ${code}`,
        ) as Error & { exitCode?: number };
        error.exitCode = code;
        reject(error);
        return;
      }
      resolve();
    });
  });
}

export function getRemoteCommandExitCode(error: unknown): number | undefined {
  if (error && typeof error === "object") {
    const exitCode = (error as { exitCode?: unknown }).exitCode;
    if (typeof exitCode === "number" && Number.isInteger(exitCode)) {
      return exitCode;
    }
  }
  const message = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  const matched = /failed with exit code (-?\d+)/iu.exec(message);
  return matched ? Number(matched[1]) : undefined;
}
