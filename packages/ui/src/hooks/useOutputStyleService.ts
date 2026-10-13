import { useCallback, useEffect, useRef, useState } from "react";
import type { OutputStyle, OutputStyleConfig } from "@tcode/shared";
import { useServices } from "./useServices.js";
import { logger } from "../logger.js";

/** 界面只持有服务结果投影和未保存草稿，激活选择归 Host 设置所有者。 */
export function useOutputStyleService() {
  const { outputStyleService: service } = useServices();
  const [styles, setStyles] = useState<OutputStyle[]>([]);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const scope = useRef({ service, alive: true, busy: false, read: 0 });
  if (scope.current.service !== service) {
    scope.current.alive = false;
    scope.current = { service, alive: true, busy: false, read: 0 };
  }
  const refresh = useCallback(async () => {
    const captured = scope.current;
    const read = ++captured.read;
    setLoading(true);
    try {
      const result = await service.listStyles();
      if (captured.alive && captured === scope.current && read === captured.read) {
        setStyles(result.styles);
        setError(null);
      }
    } catch (reason) {
      if (captured.alive && captured === scope.current && read === captured.read) {
        setError(reason instanceof Error ? reason.message : String(reason));
      }
    } finally {
      if (captured.alive && captured === scope.current && read === captured.read) setLoading(false);
    }
  }, [service]);
  useEffect(() => {
    const captured = scope.current;
    captured.alive = true;
    setBusy(false);
    setStyles([]);
    setError(null);
    void refresh();
    const dispose = service.onDidChange?.(() => {
      void refresh();
    });
    return () => {
      captured.alive = false;
      captured.read++;
      dispose?.dispose();
    };
  }, [service, refresh]);
  const act = useCallback(
    async (operation: (isCurrent: () => boolean) => Promise<void>) => {
      const captured = scope.current;
      if (captured.busy || !captured.alive) return false;
      // 文件选择也是操作的一部分；同步门禁防止 React 更新前重复点击形成两次写入。
      captured.busy = true;
      const isCurrent = () => captured.alive && captured === scope.current;
      setBusy(true);
      setError(null);
      try {
        await operation(isCurrent);
        if (!isCurrent()) return false;
        await refresh();
        return isCurrent();
      } catch (reason) {
        if (isCurrent()) setError(reason instanceof Error ? reason.message : String(reason));
        logger.warn("响应风格操作失败", { reason });
        return false;
      } finally {
        captured.busy = false;
        if (isCurrent()) setBusy(false);
      }
    },
    [refresh],
  );
  return {
    styles,
    busy,
    loading,
    error,
    refresh,
    scopeToken: scope.current,
    save: (config: OutputStyleConfig, id?: string) =>
      act(() => (id ? service.updateStyle({ id, config }) : service.addStyle({ config }))),
    remove: (id: string) => act(() => service.deleteStyle({ id })),
    select: (styleId: string) => act(() => service.setActiveStyle({ styleId })),
    importFile: (path: string) => act(() => service.importStyle({ path })),
    importSelectedFile: (pick: () => Promise<string | null>) =>
      act(async (isCurrent) => {
        const path = await pick();
        if (path && isCurrent()) await service.importStyle({ path });
      }),
  };
}
