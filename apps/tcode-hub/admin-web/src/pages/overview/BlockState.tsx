import type { ReactNode } from "react";
import { ErrorState, PageLoading } from "../../components/DataState.js";
import type { AsyncState } from "../../hooks/useAsync.js";

/**
 * 概览里的一个数据块：首次加载显示占位，首次失败显示原因与重试；
 * 已有数据时刷新失败继续显示旧数据，失败本身由「待处理」清单提示。
 */
export function BlockState<T>({
  state,
  children,
}: {
  state: AsyncState<T>;
  children: (data: T) => ReactNode;
}) {
  if (state.data !== undefined) return <>{children(state.data)}</>;
  return state.error === undefined ? (
    <PageLoading />
  ) : (
    <ErrorState error={state.error} onRetry={state.reload} />
  );
}
