import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import {
  PREVIEW_REFRESH_MIN_SPIN_MS,
  createPreviewRefreshState,
  isPreviewRefreshing,
  previewRefreshReducer,
  remainingSpinHoldMs,
} from "@/lib/previewRefresh.js";

interface PreviewRefreshControls {
  /** 0 表示首次打开或刚切换了文件；大于 0 表示用户在同一文件上点击了刷新，读取走静默路径。 */
  generation: number;
  /** 本轮刷新的读取尚未结束；刷新按钮据此禁用，进行中再次点击无效。 */
  refreshing: boolean;
  /** 刷新按钮是否旋转：进行中，且读取很快结束时补足最短时长。 */
  spinning: boolean;
  /** 用户点击刷新：代数加一。没有刷新键或进行中时无效。 */
  requestRefresh: () => void;
  /** 读取副作用在某一代读取结束（成功、失败或内容无变化）时调用；过期的代数会被忽略。 */
  settleRefresh: (generation: number) => void;
}

/**
 * 预览刷新的状态所有者（规格见 previewPaneRefresh.spec.md）。
 *
 * 刷新键变化代表切换了文件：代数在同一次渲染里归零，保证切换后第一次读取走完整加载路径，
 * A 切到 B 再切回 A 时不会沿用 A 刷新前的内容。键为 null 的预览不提供刷新。
 */
export function usePreviewRefresh(refreshKey: string | null): PreviewRefreshControls {
  const [state, dispatch] = useReducer(
    previewRefreshReducer,
    refreshKey,
    createPreviewRefreshState,
  );

  // 渲染期间同步归零：等到副作用里再归零，读取副作用会先看到旧代数而走静默路径。
  if (state.key !== refreshKey) {
    dispatch({ type: "reset", key: refreshKey });
  }
  const current = state.key === refreshKey ? state : createPreviewRefreshState(refreshKey);
  const refreshing = isPreviewRefreshing(current);
  const spinning = useMinimumActiveDuration(refreshing, PREVIEW_REFRESH_MIN_SPIN_MS);

  const requestRefresh = useCallback(() => {
    dispatch({ type: "request", key: refreshKey });
  }, [refreshKey]);
  const settleRefresh = useCallback(
    (generation: number) => {
      dispatch({ type: "settle", key: refreshKey, generation });
    },
    [refreshKey],
  );

  return {
    generation: current.generation,
    refreshing,
    spinning,
    requestRefresh,
    settleRefresh,
  };
}

/** active 变为 false 后仍保持返回 true，直到距离 active 开始至少过了 minimumMs。 */
function useMinimumActiveDuration(active: boolean, minimumMs: number): boolean {
  const [holding, setHolding] = useState(false);
  const startedAtRef = useRef(0);

  useEffect(() => {
    if (active) {
      startedAtRef.current = Date.now();
      setHolding(true);
      return undefined;
    }

    const remainingMs = remainingSpinHoldMs(startedAtRef.current, Date.now(), minimumMs);
    if (remainingMs <= 0) {
      setHolding(false);
      return undefined;
    }

    const timer = setTimeout(() => {
      setHolding(false);
    }, remainingMs);
    return () => {
      clearTimeout(timer);
    };
  }, [active, minimumMs]);

  return active || holding;
}
