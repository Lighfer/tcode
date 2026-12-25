import { create } from "zustand";
import { logger } from "@/logger.js";

export interface ConfirmDialogRequest {
  title: string;
  testId?: string;
  description?: string;
  /** 调用方已脱敏的只读声明，与普通说明分开呈现。 */
  codeBlock?: { code: string; language: string };
  /** 长路径/说明只滚动正文，不把标题和确认按钮推出PC窗口。 */
  scrollableDescription?: boolean;
  /** 稳定业务语义，仅用于界面定位，不代表授权。 */
  intent?: string;
  /** 特定业务弹框的稳定视觉规范；默认确认框不受影响。 */
  presentation?:
    | "automation-confirmation"
    | "source-server-boundary"
    | "yolo-confirmation"
    | "update-confirmation";
  confirmLabel?: string;
  confirmDisabled?: boolean;
  /** 弹窗挂载后开始只读检查；更新仅属于本次请求，关闭即取消。 */
  prepare?: (context: {
    signal: AbortSignal;
    update: (
      patch: Partial<
        Pick<ConfirmDialogRequest, "title" | "description" | "confirmLabel" | "confirmDisabled">
      >,
    ) => void;
  }) => Promise<void>;
  cancelLabel?: string;
  confirmVariant?: "default" | "destructive";
  showCloseButton?: boolean;
  showKeyboardHints?: boolean;
  compact?: boolean;
  checkbox?: { label: string; onCheckedChange: (checked: boolean) => void };
}

type ConfirmDialogChoice = "confirm" | "cancel" | "dismiss";

interface PendingConfirmDialogRequest extends ConfirmDialogRequest {
  resolve: (choice: ConfirmDialogChoice) => void;
  preparation: AbortController;
}

interface ConfirmDialogState {
  pendingRequest?: PendingConfirmDialogRequest;
  requestConfirmation: (payload: ConfirmDialogRequest, signal?: AbortSignal) => Promise<boolean>;
  requestChoice: (
    payload: ConfirmDialogRequest,
    signal?: AbortSignal,
  ) => Promise<ConfirmDialogChoice>;
  settleConfirmation: (confirmed: boolean) => void;
  settleChoice: (choice: ConfirmDialogChoice) => void;
  startPreparation: (identity: PendingConfirmDialogRequest["resolve"]) => void;
}

export const useConfirmDialogStore = create<ConfirmDialogState>((set, get) => ({
  pendingRequest: undefined,
  requestConfirmation: async (payload, signal) =>
    (await get().requestChoice(payload, signal)) === "confirm",
  requestChoice: (payload, signal) => {
    if (signal?.aborted) return Promise.resolve("dismiss");
    if (get().pendingRequest) {
      logger.warn("[ConfirmDialogStore] confirmation already in progress");
      return Promise.resolve("dismiss");
    }

    return new Promise<ConfirmDialogChoice>((resolve) => {
      const preparation = new AbortController();
      const pendingRequest: PendingConfirmDialogRequest = {
        ...payload,
        confirmDisabled: payload.prepare ? true : payload.confirmDisabled,
        preparation,
        resolve: (choice) => {
          preparation.abort();
          signal?.removeEventListener("abort", abort);
          resolve(choice);
        },
      };
      // 目标失效只能撤销自己的确认，不能结算随后打开的其它请求。
      const abort = () => {
        if (get().pendingRequest?.resolve === pendingRequest.resolve) get().settleChoice("dismiss");
      };
      signal?.addEventListener("abort", abort, { once: true });
      set({ pendingRequest });
    });
  },
  startPreparation: (identity) => {
    const request = get().pendingRequest;
    if (!request?.prepare || request.resolve !== identity) return;
    // StrictMode 或进度刷新不能启动第二份检查；迟到结果只可更新原请求。
    set({ pendingRequest: { ...request, prepare: undefined } });
    const isCurrent = () =>
      !request.preparation.signal.aborted && get().pendingRequest?.resolve === request.resolve;
    void request
      .prepare({
        signal: request.preparation.signal,
        update: (patch) => {
          if (isCurrent()) set({ pendingRequest: { ...get().pendingRequest!, ...patch } });
        },
      })
      .catch((error) => {
        if (!isCurrent()) return;
        logger.warn("[ConfirmDialogStore] confirmation preparation failed", { error });
        get().settleChoice("dismiss");
      });
  },
  settleConfirmation: (confirmed) => get().settleChoice(confirmed ? "confirm" : "cancel"),
  settleChoice: (choice) => {
    const pendingRequest = get().pendingRequest;
    if (!pendingRequest || (choice === "confirm" && pendingRequest.confirmDisabled)) {
      return;
    }

    set({ pendingRequest: undefined });
    pendingRequest.resolve(choice);
  },
}));
