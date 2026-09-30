import { useCallback, useEffect, useState } from "react";

export interface AsyncState<T> {
  data: T | undefined;
  error: unknown;
  loading: boolean;
  reload: () => void;
}

/**
 * 加载一份远端数据；`loader` 必须是引用稳定的函数（例如 `api.plugins`），
 * 引用变化或调用 `reload` 会重新加载，过期请求的结果会被丢弃。
 */
export function useAsync<T>(loader: () => Promise<T>): AsyncState<T> {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<unknown>();
  const [loading, setLoading] = useState(true);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let stale = false;
    setLoading(true);
    loader().then(
      (result) => {
        if (stale) return;
        setData(result);
        setError(undefined);
        setLoading(false);
      },
      (failure: unknown) => {
        if (stale) return;
        setError(failure);
        setLoading(false);
      },
    );
    return () => {
      stale = true;
    };
  }, [loader, version]);

  const reload = useCallback(() => setVersion((current) => current + 1), []);
  return { data, error, loading, reload };
}
