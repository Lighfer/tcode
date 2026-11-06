// 电脑控制运行时状态的查询控制器：最后发起的请求优先，销毁后不再更新。
// 约定见 settings/computerUseRuntimeStatus.spec.md。
// 运行时是否可用的事实来源是 Host；这里只持有最近一次投影，不派生、不持久化、不轮询。
import type { ComputerUseRuntimeStatus } from "@tcode/services";

export interface ComputerUseRuntimeStatusSnapshot {
  /** 最近一次成功的 Host 投影；尚未查询或通道失败时为 null。 */
  readonly status: ComputerUseRuntimeStatus | null;
  readonly checking: boolean;
}

export const IDLE_COMPUTER_USE_RUNTIME_STATUS: ComputerUseRuntimeStatusSnapshot = Object.freeze({
  status: null,
  checking: false,
});

/** 提示卡的查询上下文；没有上下文（null）表示此刻不挂载提示卡。 */
interface ComputerUseRuntimeNoticeContext {
  /** 随插件版本与安装包状态变化；变化即视为新的查询上下文，旧提示立即清除并重新查询。 */
  readonly refreshKey: string;
}

export function resolveComputerUseRuntimeNoticeContext(input: {
  pluginEnabled: boolean;
  supportsLocalWindows: boolean;
  /** 该插件在插件管理 store 中是否有在途操作（启用、停用、安装、更新、重装）。 */
  operationInFlight: boolean;
  pluginVersion: string | undefined;
  packageStatus: string | undefined;
}): ComputerUseRuntimeNoticeContext | null {
  if (!input.pluginEnabled || !input.supportsLocalWindows) return null;
  // 原因：插件管理 store 对启用开关是乐观更新，界面先变、Host 后落盘；操作在途时挂载提示卡会
  // 读到 Host 的旧状态，而此后刷新键没有变化，提示卡就再也不会刷新（故障仍在时重新启用看不到原因）。
  // 依据：在途期间不挂载，操作结束即重新挂载并查询一次，读到的是已落定的状态，不靠延时或轮询补位。
  if (input.operationInFlight) return null;
  return { refreshKey: `${input.pluginVersion ?? ""}\u0000${input.packageStatus ?? ""}` };
}

export interface ComputerUseRuntimeStatusQuery {
  /** 发起一次查询；此前仍在进行的查询结果将被丢弃。 */
  run(): void;
  /** 之后的返回不再更新界面，也不再接受 run。 */
  dispose(): void;
}

export function createComputerUseRuntimeStatusQuery(options: {
  load: () => Promise<ComputerUseRuntimeStatus>;
  onSnapshot: (snapshot: ComputerUseRuntimeStatusSnapshot) => void;
  /** 通道本身失败（不是校验失败）时调用；界面不据此展示提示。 */
  onError?: (error: unknown) => void;
}): ComputerUseRuntimeStatusQuery {
  let generation = 0;
  let disposed = false;
  let status: ComputerUseRuntimeStatus | null = null;
  return {
    run() {
      if (disposed) return;
      generation += 1;
      const current = generation;
      // 重新检测期间保留上一次结果，只标记检测中，避免提示卡闪烁。
      options.onSnapshot({ status, checking: true });
      let pending: Promise<ComputerUseRuntimeStatus>;
      try {
        pending = options.load();
      } catch (error) {
        pending = Promise.reject(error);
      }
      pending.then(
        (next) => {
          if (disposed || current !== generation) return;
          status = next;
          options.onSnapshot({ status, checking: false });
        },
        (error: unknown) => {
          if (disposed || current !== generation) return;
          // 通道失败时事实未知：不沿用旧结果，也不伪造状态。
          status = null;
          options.onError?.(error);
          options.onSnapshot({ status: null, checking: false });
        },
      );
    },
    dispose() {
      disposed = true;
      generation += 1;
    },
  };
}
