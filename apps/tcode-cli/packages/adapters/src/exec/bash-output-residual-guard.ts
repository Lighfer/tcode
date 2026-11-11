import type { Logger } from "@tcode/contracts";
import { BASH_OUTPUT_WATCH_INTERVAL_MS } from "./execution-utils.js";

/** 输出文件连续这么久没有增长，就认为已经没有写入进程，释放看守。 */
const RESIDUAL_OUTPUT_IDLE_RELEASE_MS = 10_000;

/** 单个看守最多发起的终止次数；用尽后文件仍在增长就只报告，不无限重试。 */
const MAX_TERMINATE_ATTEMPTS = 2;

/**
 * 终止之后先让出一次采样：终止生效前文件可能还有在途写入。
 * 从第二次采样起，才用“文件是否继续增长”判断终止有没有生效。
 */
const SAMPLES_BEFORE_VERIFY = 2;

type ResidualGuardLogger = Pick<Logger, "warn" | "error">;

/** 残留看守读取输出文件大小所用的句柄。 */
export interface ResidualOutputProbe {
  /** 读取输出文件当前大小（字节）；读取失败时 reject。 */
  size(): Promise<number>;
  /** 关闭采样句柄，重复调用无副作用。 */
  close(): Promise<void>;
}

/** 一次 Bash 执行结束时移交给残留看守的内容。 */
export interface ResidualOutputTarget {
  probe: ResidualOutputProbe;
  /** 输出文件路径，仅用于日志。 */
  path: string;
  /** 根进程 pid，仅用于日志；根进程已退出，不得据此向进程发信号。 */
  pid: number;
  /** 严格超过该字节数且仍在增长时终止。 */
  limitBytes: number;
  /** 移交前已经发起过的终止次数，计入终止次数上限；取消、超时、超限发起过终止的执行记为 1，正常退出为 0。 */
  terminationsIssued?: number;
  /** 发起一次终止；允许重复调用，由调用方保证重复调用无害。抛出的异常由看守记录。 */
  terminate: () => void;
  /** 看守结束时归还调用方移交的资源（例如 Windows Job 句柄），只释放、不终止。 */
  release: () => void;
}

interface BashOutputResidualGuardOptions {
  logger?: ResidualGuardLogger;
  /** 采样周期，默认 1 秒；仅供测试缩短。 */
  intervalMs?: number;
  /** 无增长多久后释放，默认 10 秒；仅供测试缩短。 */
  idleReleaseMs?: number;
}

interface GuardEntry {
  readonly target: ResidualOutputTarget;
  timer?: NodeJS.Timeout;
  /** 上一次读取尚未返回时为 true，避免读取堆积。 */
  sampling: boolean;
  finished: boolean;
  previousSize?: number;
  lastGrowthAt: number;
  terminations: number;
  /** 最近一次终止之后已经完成的采样次数。 */
  samplesSinceTerminate: number;
}

/**
 * 命令结束后继续盯住 Bash 输出文件的看守，由执行适配器持有，生命周期与适配器一致。
 *
 * 运行期看守只在根进程存活时工作，而终止并不保证写入进程已经停止，命令退出后也可能还有
 * 后代在写。看守只由“文件仍在增长”驱动：文件没有超限时只观察，超限且仍在增长才终止，
 * 终止后再核实，仍无效就写 error 并结束，不会因为命令结束后还有后台进程就去终止它们。
 *
 * 线程安全：只在 Node 事件循环中使用；每个看守同一时刻最多有一次读取在途。
 * 资源所有权：watch() 之后，target.probe 与 target.release 的资源归看守负责归还。
 */
export class BashOutputResidualGuard {
  private readonly entries = new Set<GuardEntry>();
  private readonly logger?: ResidualGuardLogger;
  private readonly intervalMs: number;
  private readonly idleReleaseMs: number;
  private closed = false;

  constructor(options: BashOutputResidualGuardOptions = {}) {
    this.logger = options.logger;
    this.intervalMs = Math.max(1, options.intervalMs ?? BASH_OUTPUT_WATCH_INTERVAL_MS);
    this.idleReleaseMs = Math.max(0, options.idleReleaseMs ?? RESIDUAL_OUTPUT_IDLE_RELEASE_MS);
  }

  /** 当前仍在看守的目标数量。 */
  get activeCount(): number {
    return this.entries.size;
  }

  /** 接管一个目标。适配器已关闭时不再看守，立即归还资源。 */
  watch(target: ResidualOutputTarget): void {
    const entry: GuardEntry = {
      target,
      sampling: false,
      finished: false,
      lastGrowthAt: Date.now(),
      terminations: target.terminationsIssued ?? 0,
      samplesSinceTerminate: 0,
    };
    if (this.closed) {
      void this.finish(entry);
      return;
    }

    const timer = setInterval(() => void this.sample(entry), this.intervalMs);
    // 看守不能单独让进程保活，适配器关闭时由 close() 统一归还。
    timer.unref();
    entry.timer = timer;
    this.entries.add(entry);
  }

  /** 结束全部看守并归还资源，不终止任何进程；关闭之后交接的目标会被立即释放。 */
  async close(): Promise<void> {
    this.closed = true;
    await Promise.all(Array.from(this.entries, (entry) => this.finish(entry)));
  }

  private async sample(entry: GuardEntry): Promise<void> {
    if (entry.finished || entry.sampling) return;
    entry.sampling = true;
    try {
      let size: number;
      try {
        size = await entry.target.probe.size();
      } catch (error) {
        // close() 在读取途中归还了句柄时，读取失败是预期结果，不再重复报告。
        if (entry.finished) return;
        this.logger?.warn("读取 Bash 输出文件大小失败，结束残留写入看守", {
          event: "execution.bash.output_residual.read_failed",
          pid: entry.target.pid,
          path: entry.target.path,
          error: errorMessage(error),
        });
        await this.finish(entry);
        return;
      }
      if (entry.finished) return;
      await this.evaluate(entry, size);
    } finally {
      entry.sampling = false;
    }
  }

  private async evaluate(entry: GuardEntry, size: number): Promise<void> {
    const { target } = entry;
    const now = Date.now();
    // 第一次采样只建立基线，不判断增长。
    const grew = entry.previousSize !== undefined && size > entry.previousSize;
    if (entry.previousSize === undefined || grew) entry.lastGrowthAt = now;
    entry.previousSize = size;
    if (entry.terminations > 0) entry.samplesSinceTerminate += 1;

    if (size > target.limitBytes && grew) {
      if (entry.terminations === 0) {
        this.terminate(entry, size);
        return;
      }
      if (entry.samplesSinceTerminate < SAMPLES_BEFORE_VERIFY) return;
      if (entry.terminations < MAX_TERMINATE_ATTEMPTS) {
        this.terminate(entry, size);
        return;
      }
      this.logger?.error("Bash 输出文件超限后写入进程仍无法终止，停止看守", undefined, {
        event: "execution.bash.output_residual.unkillable",
        pid: target.pid,
        bytes: size,
        limitBytes: target.limitBytes,
        path: target.path,
        terminations: entry.terminations,
      });
      await this.finish(entry);
      return;
    }

    if (now - entry.lastGrowthAt >= this.idleReleaseMs) await this.finish(entry);
  }

  private terminate(entry: GuardEntry, size: number): void {
    const { target } = entry;
    entry.terminations += 1;
    entry.samplesSinceTerminate = 0;
    this.logger?.warn("Bash 输出文件超过上限且仍在增长，终止残留写入进程", {
      event: "execution.bash.output_residual.limit_exceeded",
      pid: target.pid,
      bytes: size,
      limitBytes: target.limitBytes,
      path: target.path,
      attempt: entry.terminations,
    });
    try {
      target.terminate();
    } catch (error) {
      // 终止失败不改变核实流程：次数照常计入，文件继续增长时仍会写 error。
      this.logger?.warn("终止 Bash 输出文件的残留写入进程失败", {
        event: "execution.bash.output_residual.terminate_failed",
        pid: target.pid,
        path: target.path,
        attempt: entry.terminations,
        error: errorMessage(error),
      });
    }
  }

  private async finish(entry: GuardEntry): Promise<void> {
    if (entry.finished) return;
    entry.finished = true;
    if (entry.timer) clearInterval(entry.timer);
    this.entries.delete(entry);

    const { target } = entry;
    try {
      target.release();
    } catch (error) {
      this.logRelease(target, error);
    }
    try {
      await target.probe.close();
    } catch (error) {
      this.logRelease(target, error);
    }
  }

  private logRelease(target: ResidualOutputTarget, error: unknown): void {
    this.logger?.warn("归还 Bash 输出文件看守持有的资源失败", {
      event: "execution.bash.output_residual.release_failed",
      pid: target.pid,
      path: target.path,
      error: errorMessage(error),
    });
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
