import { ExclamationCircleFilled } from "./icons.js";
import { Alert, Button, Empty, Spin } from "antd";
import type { ReactNode } from "react";
import { describeError } from "../api/describeError.js";
import type { AsyncState } from "../hooks/useAsync.js";

/** 页面或区块首次加载中的提示。 */
export function PageLoading({ text = "加载中…" }: { text?: string }) {
  return (
    <div className="state-block" role="status" aria-live="polite">
      <Spin size="small" />
      <span className="muted">{text}</span>
    </div>
  );
}

/** 加载失败：给出原因与重试。 */
export function ErrorState({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  return (
    <div className="state-block" role="alert">
      <ExclamationCircleFilled className="state-block__icon" />
      <div className="state-block__title">加载失败</div>
      <div className="state-block__detail">{describeError(error)}</div>
      <Button onClick={onRetry}>重试</Button>
    </div>
  );
}

/** 空数据：一句话说明，可附主要操作或「清除筛选」。 */
export function EmptyState({ title, action }: { title: string; action?: ReactNode }) {
  return (
    <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={title}>
      {action}
    </Empty>
  );
}

interface DataStateProps<T> {
  state: AsyncState<T>;
  children: (data: T) => ReactNode;
}

/**
 * 统一的数据状态：首次加载显示加载提示，首次失败显示原因与重试；
 * 已有数据后的刷新失败不丢弃旧数据，只在内容上方给出可重试的提示。
 */
export function DataState<T>({ state, children }: DataStateProps<T>) {
  const { data, error, loading, reload } = state;
  if (data === undefined) {
    return error === undefined ? <PageLoading /> : <ErrorState error={error} onRetry={reload} />;
  }
  return (
    <>
      {error === undefined ? null : (
        <Alert
          type="warning"
          showIcon
          title={`刷新失败：${describeError(error)}`}
          action={
            <Button size="small" loading={loading} onClick={reload}>
              重试
            </Button>
          }
        />
      )}
      {children(data)}
    </>
  );
}
