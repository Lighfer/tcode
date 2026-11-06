import { useCallback } from "react";
import type { ViewerSnapshot } from "#office/contract.ts";
import { call } from "#ui/rpc.ts";

/** 用户打开文档的同一可等待链；导入signal失效后不把旧错误交给新文档视图。 */
export function useOpenDocument(input: {
  onStart(): void;
  applySnapshot(snapshot: ViewerSnapshot, signal?: AbortSignal): Promise<void>;
  onFailure(error: unknown, path: string): void;
}) {
  const { onStart, applySnapshot, onFailure } = input;
  return useCallback(
    async (target: string, signal?: AbortSignal) => {
      onStart();
      try {
        const snapshot = await call<ViewerSnapshot>("open_document", { path: target }, { signal });
        signal?.throwIfAborted();
        await applySnapshot(snapshot, signal);
      } catch (error) {
        if (!signal?.aborted) onFailure(error, target);
      }
    },
    [onStart, applySnapshot, onFailure],
  );
}
