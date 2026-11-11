import { subscribeBashOutputProgress } from "./bash-progress-poller.js";
import { buildBashOutputPreview } from "./bash-output-preview.js";
import type { ResidualOutputProbe } from "./bash-output-residual-guard.js";
import { constants } from "node:fs";
import { lstat, mkdir, open, rm, statfs, type FileHandle } from "node:fs/promises";
import { dirname } from "node:path";
import { BASH_OUTPUT_WATCH_INTERVAL_MS } from "./execution-utils.js";
import { decodeExecutionOutputBuffer } from "./outputEncoding.js";
import type { ExecutionStreamResult, ExecutionOutputPreview } from "@tcode/contracts";

const OUTPUT_FILE_MODE = 0o600;
const PROGRESS_TAIL_MAX_BYTES = 4096;

interface BashFileOutputWatchOptions {
  /** 采样周期，默认 1 秒；仅供测试缩短。 */
  intervalMs?: number;
  /** 读取文件大小失败时回调；同一段连续失败只回调一次，看守继续按周期重试。 */
  onReadFailure?: (error: unknown) => void;
}

/**
 * Bash 只持有文件身份和观察器；原始输出由子进程写入，不经过 Node collector。
 *
 * 除写句柄（只用于让子进程继承，spawn 后即关闭）外，prepare() 还会打开一个只读采样句柄，
 * 用 fstat 读取文件大小：前台命令结算会删除未保留的输出文件，之后路径不可用，
 * 但仍握着句柄的写入进程还在占用磁盘，通过句柄才能继续看到文件大小。
 * 采样句柄由本对象持有，直到 takeObserver() 把所有权移交给残留看守，或 releaseObserver()/discard() 关闭。
 */
export class BashFileOutput {
  private handle?: FileHandle;
  private observer?: FileHandle;
  private created = false;
  private prepared = false;
  private watchTimer?: NodeJS.Timeout;
  private unsubscribeProgress?: () => void;
  private progressDelay?: NodeJS.Timeout;

  constructor(
    readonly path: string,
    private readonly platform: NodeJS.Platform,
    private readonly legacyEncoding: string | null,
  ) {}

  get fd(): number | undefined {
    return this.handle?.fd;
  }

  async prepare(): Promise<void> {
    await mkdir(dirname(this.path), { recursive: true });
    const existing = await lstat(this.path).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
      return undefined;
    });
    // Windows 的 append-only 句柄被 MSYS 判为只读；Windows 必须用 w。

    const flags =
      this.platform === "win32"
        ? "w"
        : constants.O_WRONLY | constants.O_CREAT | constants.O_APPEND | (constants.O_NOFOLLOW ?? 0);
    this.handle = await open(this.path, flags, OUTPUT_FILE_MODE);
    this.created = existing === undefined;
    this.prepared = true;
    this.observer = await open(this.path, "r");
  }

  /** 关闭写句柄；子进程继承的描述符不受影响。采样句柄不在这里关闭。 */
  async close(): Promise<void> {
    const handle = this.handle;
    this.handle = undefined;
    // fd 清理失败不能覆盖取消/退出结果，也不能阻止 adapter 释放其它生命周期资源。
    await handle?.close().catch(() => undefined);
  }

  /**
   * 把采样句柄的所有权交给调用方（残留看守）；之后 releaseObserver()/discard() 不再关闭它。
   * 没有采样句柄（未 prepare、已移交或已关闭）时返回 undefined。
   */
  takeObserver(): ResidualOutputProbe | undefined {
    const observer = this.observer;
    if (!observer) return undefined;
    this.observer = undefined;

    let closed = false;
    return {
      size: async () => (await observer.stat()).size,
      close: async () => {
        if (closed) return;
        closed = true;
        await observer.close();
      },
    };
  }

  /** 关闭仍由本对象持有的采样句柄；已经移交的句柄不受影响。 */
  async releaseObserver(): Promise<void> {
    const observer = this.observer;
    this.observer = undefined;
    // fd 清理失败不能覆盖取消/退出结果，也不能阻止 adapter 释放其它生命周期资源。
    await observer?.close().catch(() => undefined);
  }

  async discard(): Promise<void> {
    await this.close();
    await this.releaseObserver();
    if (this.created) {
      // 清理失败不能覆盖取消/spawn 的真实结果，也不能删除原有文件。
      await rm(this.path, { force: true }).catch(() => undefined);
    }
    this.prepared = false;
  }

  /**
   * 周期性读取文件大小，严格超过 maxBytes 时回调一次并停止。
   * 读取在途时不发起新的采样；读取失败交给 onReadFailure，不再静默忽略。
   */
  watchLimit(
    maxBytes: number,
    onLimit: (observedBytes: number) => void,
    options: BashFileOutputWatchOptions = {},
  ): void {
    this.stopWatching();
    let checking = false;
    let failing = false;
    const timer = setInterval(() => {
      if (checking) return;
      checking = true;
      void this.observedSize()
        .then(
          (size) => {
            failing = false;
            // 读取可以在 exit 或后台移交之后才返回；旧观察器不能终止新状态。
            if (this.watchTimer !== timer || size <= maxBytes) return;
            this.stopWatching();
            onLimit(size);
          },
          (error: unknown) => {
            // 读取失败意味着看守暂时失效，必须让调用方记录；同一段连续失败只报告一次，避免刷屏。
            if (this.watchTimer !== timer || failing) return;
            failing = true;
            options.onReadFailure?.(error);
          },
        )
        .finally(() => {
          checking = false;
        });
    }, options.intervalMs ?? BASH_OUTPUT_WATCH_INTERVAL_MS);
    timer.unref();
    this.watchTimer = timer;
  }

  private async observedSize(): Promise<number> {
    const observer = this.observer;
    if (!observer) throw new Error(`输出文件采样句柄不可用: ${this.path}`);
    return (await observer.stat()).size;
  }

  stopWatching(): void {
    if (this.watchTimer) clearInterval(this.watchTimer);
    this.unsubscribeProgress?.();
    if (this.progressDelay) clearTimeout(this.progressDelay);
    this.watchTimer = undefined;
    this.unsubscribeProgress = undefined;
    this.progressDelay = undefined;
  }

  watchProgress(
    maxBytes: number,
    delayMs: number,
    intervalMs: number,
    onRead: (output: ExecutionStreamResult, preview: ExecutionOutputPreview) => void,
  ): void {
    this.unsubscribeProgress?.();
    this.unsubscribeProgress = undefined;
    if (this.progressDelay) clearTimeout(this.progressDelay);
    this.progressDelay = setTimeout(() => {
      this.progressDelay = undefined;
      let previousLines = 0;
      this.unsubscribeProgress = subscribeBashOutputProgress(intervalMs, async (isActive) => {
        const output = await readBashOutput(
          this.path,
          Math.min(maxBytes, PROGRESS_TAIL_MAX_BYTES),
          true,
          this.legacyEncoding,
        );
        // 共享 interval 仍在服务其他任务；取消/重订阅后必须丢弃本订阅迟到的读取。
        if (!isActive()) return;
        const preview = buildBashOutputPreview(
          output.text,
          output.bytesRead,
          output.bytes,
          previousLines,
        );
        previousLines = preview.totalLines;
        onRead(output, preview);
      });
    }, delayMs);
    this.progressDelay.unref();
  }

  async result(maxBytes: number): Promise<ExecutionStreamResult> {
    if (!this.prepared) return { text: "", bytes: 0, truncated: false };
    try {
      const { bytesRead: _bytesRead, ...result } = await readBashOutput(
        this.path,
        maxBytes,
        false,
        this.legacyEncoding,
      );
      return result;
    } catch (error) {
      const code = error instanceof Error && "code" in error ? String(error.code) : "unknown";
      return {
        text: `<bash output unavailable: output file ${this.path} could not be read (${code}).>`,
        bytes: 0,
        truncated: false,
      };
    }
  }
}

export async function readBashOutput(
  path: string,
  maxBytes: number,
  tail: boolean,
  legacyEncoding: string | null,
): Promise<ExecutionStreamResult & { bytesRead: number }> {
  const handle = await open(path, "r");
  try {
    const { size } = await handle.stat();
    const length = Math.min(size, Math.max(0, maxBytes));
    const offset = tail ? size - length : 0;
    const buffer = Buffer.allocUnsafe(length);
    let bytesRead = 0;
    while (bytesRead < length) {
      const read = await handle.read(buffer, bytesRead, length - bytesRead, offset + bytesRead);
      if (read.bytesRead === 0) break;
      bytesRead += read.bytesRead;
    }
    return {
      text: decodeExecutionOutputBuffer(buffer.subarray(0, bytesRead), legacyEncoding),
      bytes: size,
      bytesRead,
      truncated: size > bytesRead,
      artifactPath: path,
      artifactBytes: size,
      artifactTruncated: false,
    };
  } finally {
    await handle.close();
  }
}

export async function diagnoseLostBashOutput(outputPath: string): Promise<string | undefined> {
  try {
    const outputDirectory = dirname(outputPath);
    const fileSystem = await statfs(outputDirectory, { bigint: true });
    const availableMegabytes = (fileSystem.bavail * fileSystem.bsize) / (1024n * 1024n);
    const recoveryHint = "Free up space on this filesystem.";
    if (availableMegabytes < 0n) return undefined;
    if (availableMegabytes < 10n) {
      return `Command output was lost: the temp filesystem at ${outputDirectory} is full (${availableMegabytes}MB free). The child process's stdout/stderr writes failed with ENOSPC. ${recoveryHint}`;
    }
    if (fileSystem.files > 0n && fileSystem.ffree < 1000n) {
      return `Command output was lost: the temp filesystem at ${outputDirectory} is out of inodes (${fileSystem.ffree} free). The child process's stdout/stderr writes failed with ENOSPC. ${recoveryHint}`;
    }
  } catch {}
  return undefined;
}
