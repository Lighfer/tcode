import type * as Koffi from "koffi";
import type { Logger } from "@tcode/contracts";

const JOB_OBJECT_EXTENDED_LIMIT_INFORMATION = 9;
const JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE = 0x0000_2000;
const PROCESS_SET_QUOTA = 0x0100;
const PROCESS_TERMINATE = 0x0001;

type WindowsJobHandle = object;

/** Job Object 的失败都是可回退的降级（回到 taskkill），只需要把原因记录下来。 */
type JobObjectLogger = Pick<Logger, "warn">;

export interface WindowsJobObjectController {
  terminate(): void;
  close(): void;
}

export interface WindowsJobObjectApi {
  /**
   * killOnClose 为 true 时，关闭最后一个句柄会结束 job 内的全部进程（MCP stdio 使用）；
   * 为 false 时只有显式 terminate 才会结束进程，用于保持 Bash 后台进程在命令结束后继续存活的语义。
   */
  create(killOnClose: boolean): WindowsJobHandle | undefined;
  assign(job: WindowsJobHandle, pid: number): boolean;
  terminate(job: WindowsJobHandle): void;
  close(job: WindowsJobHandle): void;
}

interface AttachOptions {
  api?: WindowsJobObjectApi;
  /** 默认 true。Bash 传 false，原因见 windows-process-tree.spec.md。 */
  killOnClose?: boolean;
  logger?: JobObjectLogger;
  platform?: NodeJS.Platform;
}

/**
 * 把已启动的进程挂入新建的 Job Object，之后它派生的后代（包括父进程已退出、`taskkill /T`
 * 追不到的）都属于同一个 job，可以用 `terminate()` 一次结束。
 *
 * 不可用时返回 undefined 并保持既有的 taskkill 回退，不影响调用方；但降级必须在日志里
 * 可见：加载失败整个进程记一次，挂入失败每个进程记一条（含 pid 与原因）。
 * 注意是 spawn 之后才挂入，挂入前已经创建的后代不在 job 内。
 */
export async function attachProcessToWindowsJobObject(
  pid: number,
  options: AttachOptions = {},
): Promise<WindowsJobObjectController | undefined> {
  if ((options.platform ?? process.platform) !== "win32") return undefined;
  if (!Number.isInteger(pid) || pid <= 0) return undefined;

  const api = options.api ?? (await defaultApiLoader.load(options.logger));
  if (!api) return undefined;

  let job: WindowsJobHandle | undefined;
  let failure: string | undefined;
  try {
    job = api.create(options.killOnClose ?? true);
    if (!job) {
      failure = "CreateJobObject 或 SetInformationJobObject 返回失败";
    } else if (!api.assign(job, pid)) {
      failure = "AssignProcessToJobObject 返回失败（进程可能已退出，或已属于不允许嵌套的 job）";
    }
  } catch (error) {
    failure = describeError(error);
  }

  if (failure !== undefined || !job) {
    options.logger?.warn("Windows Job Object 挂入失败，进程树回收回退到 taskkill", {
      error: failure ?? "unknown",
      event: "windows.job_object.attach_failed",
      pid,
    });
    if (job) closeJobAfterFailure(api, job, pid, options.logger);
    return undefined;
  }

  const attachedJob = job;
  let closed = false;
  return {
    terminate() {
      if (!closed) api.terminate(attachedJob);
    },
    close() {
      if (closed) return;
      closed = true;
      api.close(attachedJob);
    },
  };
}

/** 挂入失败后的句柄清理；清理本身失败也不能阻断 taskkill 回退，但要留下记录。 */
function closeJobAfterFailure(
  api: WindowsJobObjectApi,
  job: WindowsJobHandle,
  pid: number,
  logger: JobObjectLogger | undefined,
): void {
  try {
    api.close(job);
  } catch (error) {
    logger?.warn("Windows Job Object 句柄关闭失败", {
      error: describeError(error),
      event: "windows.job_object.close_failed",
      pid,
    });
  }
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

type ApiLoadResult = { api: WindowsJobObjectApi } | { error: unknown };

interface WindowsJobObjectApiLoaderOptions {
  /** 测试用注入点：默认动态导入 koffi。 */
  importKoffi?: () => Promise<unknown>;
}

/**
 * 懒加载原生接口并缓存结果（含失败）。加载失败不会重试，也只在第一次拿到日志器的调用里
 * 记一次 warn：0.0.18 的安装包缺 koffi，原来的静默 catch 让问题无声无息持续了整个版本。
 */
export function createWindowsJobObjectApiLoader(options: WindowsJobObjectApiLoaderOptions = {}) {
  const importKoffi = options.importKoffi ?? (() => import("koffi"));
  let loading: Promise<ApiLoadResult> | undefined;
  let failureReported = false;
  return {
    async load(logger?: JobObjectLogger): Promise<WindowsJobObjectApi | undefined> {
      loading ??= createWindowsJobObjectApi(importKoffi);
      const result = await loading;
      if ("api" in result) return result.api;
      if (logger && !failureReported) {
        failureReported = true;
        logger.warn("Windows Job Object 原生模块加载失败，进程树回收回退到 taskkill", {
          arch: process.arch,
          error: describeError(result.error),
          event: "windows.job_object.load_failed",
          platform: process.platform,
        });
      }
      return undefined;
    },
  };
}

const defaultApiLoader = createWindowsJobObjectApiLoader();

/**
 * 在 spawn 之前加载原生接口。挂入发生在 spawn 之后，首次动态导入 koffi 要十几毫秒，
 * 而 Git Bash 的 `bin\bash.exe` 启动后约 9 ms 就会拉起真正的 `usr\bin\bash.exe`，
 * 挂入前已创建的后代不在 job 内；提前加载后，挂入只剩微任务级的延迟。
 * 加载失败只记录一次 warn（见 createWindowsJobObjectApiLoader），不会抛出。
 */
export async function preloadWindowsJobObjectApi(logger?: JobObjectLogger): Promise<void> {
  await defaultApiLoader.load(logger);
}

async function createWindowsJobObjectApi(
  importKoffi: () => Promise<unknown>,
): Promise<ApiLoadResult> {
  try {
    const koffiModule = (await importKoffi()) as Record<string, unknown>;
    const koffi = ("default" in koffiModule ? koffiModule.default : koffiModule) as typeof Koffi;
    const kernel32 = koffi.load("kernel32.dll");
    const handleType = koffi.pointer("HANDLE", koffi.opaque());
    const basicLimitInformation = koffi.struct("JOBOBJECT_BASIC_LIMIT_INFORMATION", {
      PerProcessUserTimeLimit: "int64",
      PerJobUserTimeLimit: "int64",
      LimitFlags: "uint32",
      MinimumWorkingSetSize: "size_t",
      MaximumWorkingSetSize: "size_t",
      ActiveProcessLimit: "uint32",
      Affinity: "uintptr_t",
      PriorityClass: "uint32",
      SchedulingClass: "uint32",
    });
    const ioCounters = koffi.struct("IO_COUNTERS", {
      ReadOperationCount: "uint64",
      WriteOperationCount: "uint64",
      OtherOperationCount: "uint64",
      ReadTransferCount: "uint64",
      WriteTransferCount: "uint64",
      OtherTransferCount: "uint64",
    });
    const extendedLimitInformation = koffi.struct("JOBOBJECT_EXTENDED_LIMIT_INFORMATION", {
      BasicLimitInformation: basicLimitInformation,
      IoInfo: ioCounters,
      ProcessMemoryLimit: "size_t",
      JobMemoryLimit: "size_t",
      PeakProcessMemoryUsed: "size_t",
      PeakJobMemoryUsed: "size_t",
    });

    const createJobObject = kernel32.func("__stdcall", "CreateJobObjectW", handleType, [
      "void *",
      "str16",
    ]);
    const setInformationJobObject = kernel32.func("__stdcall", "SetInformationJobObject", "bool", [
      handleType,
      "uint32",
      koffi.pointer(extendedLimitInformation),
      "uint32",
    ]);
    const openProcess = kernel32.func("__stdcall", "OpenProcess", handleType, [
      "uint32",
      "bool",
      "uint32",
    ]);
    const assignProcessToJobObject = kernel32.func(
      "__stdcall",
      "AssignProcessToJobObject",
      "bool",
      [handleType, handleType],
    );
    const terminateJobObject = kernel32.func("__stdcall", "TerminateJobObject", "bool", [
      handleType,
      "uint32",
    ]);
    const closeHandle = kernel32.func("__stdcall", "CloseHandle", "bool", [handleType]);

    const api = {
      create(killOnClose) {
        const job = createJobObject(null, null) as WindowsJobHandle | null;
        if (!job) return undefined;
        // 不带 KILL_ON_JOB_CLOSE 的 job 不需要任何限制；跳过设置也就少一个失败点。
        if (!killOnClose) return job;
        const limits = {
          BasicLimitInformation: {
            PerProcessUserTimeLimit: 0,
            PerJobUserTimeLimit: 0,
            LimitFlags: JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
            MinimumWorkingSetSize: 0,
            MaximumWorkingSetSize: 0,
            ActiveProcessLimit: 0,
            Affinity: 0,
            PriorityClass: 0,
            SchedulingClass: 0,
          },
          IoInfo: {
            ReadOperationCount: 0,
            WriteOperationCount: 0,
            OtherOperationCount: 0,
            ReadTransferCount: 0,
            WriteTransferCount: 0,
            OtherTransferCount: 0,
          },
          ProcessMemoryLimit: 0,
          JobMemoryLimit: 0,
          PeakProcessMemoryUsed: 0,
          PeakJobMemoryUsed: 0,
        };
        if (
          !setInformationJobObject(
            job,
            JOB_OBJECT_EXTENDED_LIMIT_INFORMATION,
            limits,
            koffi.sizeof(extendedLimitInformation),
          )
        ) {
          closeHandle(job);
          return undefined;
        }
        return job;
      },
      assign(job, pid) {
        const processHandle = openProcess(
          PROCESS_SET_QUOTA | PROCESS_TERMINATE,
          false,
          pid,
        ) as WindowsJobHandle | null;
        if (!processHandle) return false;
        try {
          return Boolean(assignProcessToJobObject(job, processHandle));
        } finally {
          closeHandle(processHandle);
        }
      },
      terminate(job) {
        terminateJobObject(job, 1);
      },
      close(job) {
        closeHandle(job);
      },
    } satisfies WindowsJobObjectApi;
    return { api };
  } catch (error) {
    // 原生模块或 Windows API 不可用：返回原始错误交给 load() 记录，调用方回退到 taskkill。
    return { error };
  }
}
