import { applyHubSkillRuntimeEnv } from "@tcode/shared/node";
import { spawn, type ChildProcess, type StdioOptions } from "node:child_process";
import {
  attachProcessToWindowsJobObject,
  preloadWindowsJobObjectApi,
  type WindowsJobObjectController,
} from "../mcp/windows-job-object.js";
import type { BashFileOutput } from "./bash-file-output.js";
import { applyBashSourcesToExecutionRequest } from "./bash-startup-script.js";
import { createBashResourceTelemetry } from "./bash-resource-telemetry.js";
import { createCwdCapturePlan } from "./cwd-capture.js";
import {
  applyResolvedShellCommand,
  buildExecutionEnv,
  resolveExecutionCommand,
  setResolvedShellLoginMode,
} from "./execution-command.js";
import { NodeExecutionAdapterResults } from "./node-execution-adapter-results.js";
import { createExecutionOutputStreamDecoder } from "./outputEncoding.js";
import type { OutputCollector } from "./output-collector.js";
import {
  BASH_SIGTERM_TO_SIGKILL_MS,
  signalPosixProcessTree,
  terminateGenericPosixProcessGroup,
} from "./process-tree.js";
import {
  gitBashPreinstalledPathExport,
  revalidateShellInitSnapshotForExecution,
  supportsShellInitSnapshot,
} from "./shell-init-snapshot.js";
import {
  IO_DRAIN_TIMEOUT_MS,
  resolveDefaultOutputRootDir,
  sanitizePathSegment,
  waitForPromise,
} from "./execution-utils.js";
import type {
  ExitState,
  InternalExecutionRunOptions,
  PreparedChildSpawn,
} from "./execution-adapter-types.js";
import type { ExecutionRequest, ExecutionRunOptions } from "@tcode/contracts";

export class NodeExecutionAdapterProcess extends NodeExecutionAdapterResults {
  protected trackBashResources(
    child: ChildProcess,
    isBash: boolean,
    stopState: () => { timedOut: boolean; killed: boolean },
  ): (state: ExitState) => void {
    if (!isBash || !this.options.onToolExecResource) return () => {};
    const telemetry = createBashResourceTelemetry({
      platform: this.platform,
      processGroupId: child.pid,
      onComplete: this.options.onToolExecResource,
    });
    return (state) => {
      const stop = stopState();
      telemetry.finish(
        stop.timedOut
          ? "timeout"
          : stop.killed || state.signal
            ? "killed"
            : state.error
              ? "error"
              : "completed",
      );
    };
  }

  protected async prepareChildSpawn(
    request: ExecutionRequest,
    signal?: AbortSignal,
  ): Promise<PreparedChildSpawn> {
    const env = await applyHubSkillRuntimeEnv(
      buildExecutionEnv(request.env, {
        network: this.options.network,
        platform: this.platform,
        processEnv: this.processEnv,
      }),
    );
    const resolvedCommand = await resolveExecutionCommand(request.command, {
      cwd: request.cwd,
      env,
      platform: this.platform,
    });
    // 异步发现期间可能已取消或关闭；原 spawn 前检查太晚，不能再启动 shell init snapshot 辅助进程。
    signal?.throwIfAborted();
    if (this.closePromise) {
      throw new Error("Execution adapter is shutting down");
    }
    const rootDir =
      this.options.outputRootDir ?? resolveDefaultOutputRootDir(this.options.processEnv);
    const sessionId = sanitizePathSegment(String(request.trace?.sessionId ?? "unknown-session"));
    const snapshotEnv = resolvedCommand.envOverlay
      ? { ...env, ...resolvedCommand.envOverlay }
      : env;
    const shellInitSnapshot =
      request.command.mode === "shell" &&
      request.command.shellProfile === "posix-bash" &&
      resolvedCommand.shell === false &&
      supportsShellInitSnapshot(resolvedCommand.cwdDialect)
        ? await revalidateShellInitSnapshotForExecution(
            await this.shellInitSnapshots.getOrCreate({
              env: snapshotEnv,
              rootDir,
              shellDialect: resolvedCommand.cwdDialect,
              shellPath: resolvedCommand.file,
            }),
          )
        : undefined;
    const useLoginShell = shellInitSnapshot ? false : true;
    const resolvedShell = setResolvedShellLoginMode(resolvedCommand, useLoginShell);
    const preinstalledPathExport =
      !shellInitSnapshot &&
      resolvedCommand.cwdDialect === "git-bash" &&
      request.command.mode === "shell" &&
      request.command.shellProfile === "posix-bash"
        ? gitBashPreinstalledPathExport(snapshotEnv)
        : undefined;
    const requestWithSources = applyBashSourcesToExecutionRequest(
      preinstalledPathExport && request.command.mode === "shell"
        ? {
            ...request,
            command: {
              ...request.command,
              command: `${preinstalledPathExport}\n${request.command.command}`,
            },
          }
        : request,
      {
        leadingSources: shellInitSnapshot
          ? [
              {
                optional: true,
                path: shellInitSnapshot.path,
                shellPath: shellInitSnapshot.shellPath,
              },
            ]
          : [],
        rootDir,
        sessionId,
        shellDialect: resolvedCommand.cwdDialect,
      },
    );
    const capturePlan = createCwdCapturePlan(requestWithSources, {
      dialect: resolvedCommand.cwdDialect,
      platform: this.platform,
    });
    const command =
      capturePlan.command === requestWithSources.command
        ? requestWithSources.command.mode === "shell"
          ? applyResolvedShellCommand(resolvedShell, requestWithSources.command.command)
          : resolvedShell
        : await resolveExecutionCommand(capturePlan.command, {
            cwd: request.cwd,
            env,
            platform: this.platform,
            resolvedShell,
          });
    const spawnEnv = command.envOverlay ? { ...env, ...command.envOverlay } : env;
    const baseOptions = {
      cwd: request.cwd,
      detached: this.platform !== "win32",
      env: spawnEnv,
      shell: command.shell,
      stdio: [
        request.stdin === undefined ? "ignore" : "pipe",
        "pipe",
        "pipe",
      ] satisfies StdioOptions,
      windowsHide: true,
    };

    return {
      command,
      cwdDialect: command.cwdDialect,
      cwdFilePath: capturePlan.cwdFilePath,
      spawnOptions: baseOptions,
    };
  }

  /** 结束 Windows 进程树的 taskkill；独立成方法，测试可以替换为可控的假进程。 */
  protected spawnTaskkillTree(pid: number): ChildProcess {
    return spawn("taskkill", ["/pid", String(pid), "/T", "/F"], {
      stdio: "ignore",
      windowsHide: true,
    });
  }

  /**
   * spawn 之前预加载 Job Object 的原生接口，让 spawn 后的挂入只剩微任务级延迟：
   * Git Bash 的 `bin\bash.exe` 约 9 ms 就会拉起真正的 bash，挂入前创建的后代不在 job 内。
   * 注入了自定义 factory（测试）或非 Windows 时不做任何事。
   */
  protected async preloadWindowsJobObject(): Promise<void> {
    if (this.platform !== "win32" || this.options.windowsJobObjectFactory) return;
    await preloadWindowsJobObjectApi(this.options.logger);
  }

  /**
   * 把 Windows Bash 的根进程挂入 Job Object，返回的控制器由调用方持有，
   * 直到命令正常结束（只关闭句柄）或被取消（交给 terminateProcessTree 终止）。
   *
   * 只有 Windows 且进程仍在运行时才挂入；挂入失败不影响命令执行，取消时回退到 taskkill，
   * 但会带 pid 与原因记一条 warn，避免降级无声无息。
   */
  protected async attachWindowsJobObject(
    child: ChildProcess,
  ): Promise<WindowsJobObjectController | undefined> {
    const pid = child.pid;
    if (this.platform !== "win32" || pid === undefined) return undefined;
    // 根进程已经退出时没有可托管的对象，也避免把复用的 pid 误挂进 job。
    if (child.exitCode !== null || child.signalCode !== null) return undefined;

    try {
      // 不带 KILL_ON_JOB_CLOSE：后台 Bash 在命令结束后允许继续运行，只有显式取消才结束 job 内进程。
      const factory =
        this.options.windowsJobObjectFactory ??
        ((targetPid: number) =>
          attachProcessToWindowsJobObject(targetPid, {
            killOnClose: false,
            ...(this.options.logger ? { logger: this.options.logger } : {}),
          }));
      return await factory(pid);
    } catch (error) {
      this.options.logger?.warn("Bash 进程树托管挂入失败，取消时只能使用 taskkill", {
        error: error instanceof Error ? error.message : String(error),
        event: "execution.bash.job_object_attach.failed",
        pid,
      });
      return undefined;
    }
  }

  /**
   * 释放 Bash 的 Job Object：terminate 为 true 时先结束 job 内全部进程再关闭句柄，
   * 为 false 时只关闭句柄（job 内进程保持原样）。任何一步失败都不阻断后续步骤，
   * 只记录带 pid 与原因的 warn。
   */
  protected releaseWindowsJobObject(
    job: WindowsJobObjectController,
    pid: number | undefined,
    terminate: boolean,
  ): void {
    if (terminate) {
      try {
        job.terminate();
      } catch (error) {
        this.options.logger?.warn("Bash 进程树托管终止失败", {
          error: error instanceof Error ? error.message : String(error),
          event: "execution.bash.job_object_terminate.failed",
          pid,
        });
      }
    }
    try {
      job.close();
    } catch (error) {
      this.options.logger?.warn("Bash 进程树托管句柄关闭失败", {
        error: error instanceof Error ? error.message : String(error),
        event: "execution.bash.job_object_close.failed",
        pid,
      });
    }
  }

  /**
   * 启动 Bash 输出文件的运行期看守：文件超过上限时记 warn 并回调 onExceeded，
   * 采样读取失败时每段连续失败记一条 warn。规则见 bash-output-limit.spec.md。
   */
  protected startBashLimitWatch(
    file: BashFileOutput,
    pid: number | undefined,
    limitBytes: number,
    onExceeded: () => void,
  ): void {
    file.watchLimit(
      limitBytes,
      (observedBytes) => {
        this.options.logger?.warn("Bash 输出文件超过上限，终止命令", {
          event: "execution.bash.output_limit.exceeded",
          pid,
          bytes: observedBytes,
          limitBytes,
          path: file.path,
        });
        onExceeded();
      },
      {
        intervalMs: this.options.outputWatchIntervalMs,
        onReadFailure: (error) =>
          this.options.logger?.warn("读取 Bash 输出文件大小失败，输出上限看守暂时失效", {
            event: "execution.bash.output_watch.read_failed",
            pid,
            path: file.path,
            error: error instanceof Error ? error.message : String(error),
          }),
      },
    );
  }

  /**
   * Bash 命令结束（含启动失败）时收尾输出文件：把采样句柄和尚未被终止流程接管的 Job 句柄
   * 移交给残留看守，由它继续核实写入是否已经停止，规则见 bash-output-limit.spec.md。
   *
   * 没有可看守的内容（没有采样句柄，或根进程没有 pid）时，只归还 Job 句柄、不终止进程，
   * 并关闭仍由 file 持有的采样句柄。
   *
   * @param args.pendingWindowsJob 尚未交给 terminateProcessTree 的 Job 挂入结果；终止流程已接管时传 undefined。
   * @param args.terminationsIssued 本次执行已经对进程树发起过的终止次数，计入看守的终止次数上限。
   */
  protected async settleBashOutput(args: {
    file: BashFileOutput;
    rootPid: number | undefined;
    limitBytes: number;
    pendingWindowsJob: Promise<WindowsJobObjectController | undefined> | undefined;
    terminationsIssued: number;
  }): Promise<void> {
    const { file, rootPid, limitBytes, terminationsIssued } = args;
    const windowsJob = args.pendingWindowsJob ? await args.pendingWindowsJob : undefined;
    const probe = rootPid === undefined ? undefined : file.takeObserver();
    if (!probe || rootPid === undefined) {
      if (windowsJob) this.releaseWindowsJobObject(windowsJob, rootPid, false);
      await file.releaseObserver();
      return;
    }

    this.residualOutputGuard.watch({
      probe,
      path: file.path,
      pid: rootPid,
      limitBytes,
      terminationsIssued,
      terminate: () => this.terminateResidualProcessTree(rootPid, windowsJob),
      // 只关闭、不终止：Bash 的 Job 不带 KILL_ON_JOB_CLOSE，没有超限的后台进程保持原有存活语义。
      release: () => {
        if (windowsJob) this.releaseWindowsJobObject(windowsJob, rootPid, false);
      },
    });
  }

  /**
   * 根进程已经退出后，终止仍在写输出文件的残留进程。
   *
   * 此时不能再按 pid 执行 taskkill 或向 pid 发信号：pid 可能已被其他进程复用。
   * Windows 只能按 Job 归属终止，没有 Job 时无事可做，由残留看守的 error 日志让问题可见；
   * POSIX 向根进程组发送 SIGKILL：进程组仍有成员时，系统不会把这个编号分配给其他进程。
   * 进程组已经没有成员时 process.kill 抛出 ESRCH，由看守记录。
   */
  protected terminateResidualProcessTree(
    rootPid: number,
    windowsJob: WindowsJobObjectController | undefined,
  ): void {
    if (this.platform === "win32") {
      if (windowsJob) this.releaseWindowsJobObject(windowsJob, rootPid, true);
      return;
    }
    process.kill(-rootPid, "SIGKILL");
  }

  /**
   * 终止子进程树。
   *
   * Windows 的 Bash 额外传入 `windowsJob`：`taskkill /T` 只沿 ParentProcessId 向下追根，
   * Git Bash（MSYS）启动的后代其父进程常不在根进程的树内，取消后会继续存活；
   * Job Object 按归属回收，所以 taskkill 收尾后再终止 job。
   * job 的所有权随本调用转移，由这里终止并关闭句柄，shutdown 通过 pendingBashProcessTreeKills 等待完成。
   */
  protected terminateProcessTree(
    child: ChildProcess,
    useBashProcessTreeStop: boolean,
    windowsJob?: WindowsJobObjectController,
  ): void {
    if (!child.pid) {
      child.kill("SIGTERM");
      return;
    }

    if (this.platform === "win32") {
      const pid = child.pid;
      const killer = this.spawnTaskkillTree(pid);
      const taskkillCompletion = new Promise<void>((resolve) => {
        killer.once("error", () => {
          child.kill("SIGKILL");
          resolve();
        });
        killer.once("close", () => resolve());
      });
      const completion = windowsJob
        ? taskkillCompletion.then(() => this.releaseWindowsJobObject(windowsJob, pid, true))
        : taskkillCompletion;
      if (useBashProcessTreeStop) {
        // 直写后不再等待 pipe EOF，shutdown 必须显式等待 taskkill 收尾，避免提前释放资源。
        this.pendingBashProcessTreeKills.set(completion, killer);
        void completion.finally(() => this.pendingBashProcessTreeKills.delete(completion));
      }
      return;
    }

    if (!useBashProcessTreeStop) {
      // PPID 后代枚举只修复 Bash job-control 的跨 PGID 清理；通用 hook、
      // shell 和 argv execution 必须保留既有进程组边界，避免修复能力扩散到其它调用方。
      terminateGenericPosixProcessGroup(child);
      return;
    }

    const rootPid = child.pid;
    // Bash job control、pipeline、xargs 和 PTY 可以把 worker 放入不同 PGID。
    // 两阶段清理各自快照当时的 PPID 后代，不跨阶段记忆进程身份。
    void signalPosixProcessTree(rootPid, "SIGTERM");
    let timer!: NodeJS.Timeout;
    const escalation = new Promise<void>((resolve) => {
      timer = setTimeout(() => {
        try {
          process.kill(-rootPid, "SIGKILL");
        } catch {
          // 直接的 force group kill 只做 best effort，随后仍会执行完整杀树。
        }
        // shutdown 等待实际查表与信号发送，不能在异步杀树刚启动时就释放清理所有权。
        void signalPosixProcessTree(rootPid, "SIGKILL").then(resolve);
      }, BASH_SIGTERM_TO_SIGKILL_MS);
      timer.unref?.();
    });
    this.pendingBashProcessTreeKills.set(escalation, timer);
    void escalation.finally(() => {
      this.pendingBashProcessTreeKills.delete(escalation);
    });
  }

  protected destroyChildOutputStreams(child: ChildProcess): void {
    child.stdout?.destroy();
    child.stderr?.destroy();
  }

  protected attachPipedOutput(
    child: ChildProcess,
    stdout: OutputCollector,
    stderr: OutputCollector,
    encoding: string | null,
    options: ExecutionRunOptions,
  ): void {
    for (const [name, collector] of [
      ["stdout", stdout],
      ["stderr", stderr],
    ] as const) {
      const stream = child[name];
      const decoder = createExecutionOutputStreamDecoder(encoding);
      stream?.on("data", (chunk: Buffer | string) => {
        const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        collector.append(buffer, stream);
        this.emit(options, {
          type: name,
          chunk: buffer,
          text: decoder.write(buffer),
          timestamp: new Date(),
        });
      });
    }
  }

  protected writeChildInput(
    child: ChildProcess,
    input: ExecutionRequest["stdin"],
  ): () => Error | undefined {
    let failure: Error | undefined;
    if (input !== undefined && child.stdin) {
      const capture = (error: Error) => {
        failure ??= error;
      };
      // Hook 可以提前关闭 stdin，异步 EPIPE 必须有监听，不能让 Agent 崩溃。
      child.stdin.on("error", capture);
      try {
        child.stdin.end(input);
      } catch (error) {
        capture(error instanceof Error ? error : new Error(String(error)));
      }
    }
    return () => failure;
  }

  protected async drainChildOutput(
    child: ChildProcess,
    closed: Promise<void>,
    options: InternalExecutionRunOptions,
    terminationRequested: boolean,
  ): Promise<void> {
    if (await waitForPromise(closed, IO_DRAIN_TIMEOUT_MS)) return;
    // 通用 argv/Hook 保留 pipe EOF 所有权；Bash 直写文件不会进入此路径。
    if (options.shouldRetainExecutionAfterRootExit?.() === true) {
      await closed;
      return;
    }
    if (!terminationRequested) this.terminateProcessTree(child, false);
    if (!(await waitForPromise(closed, IO_DRAIN_TIMEOUT_MS))) this.destroyChildOutputStreams(child);
  }
}
