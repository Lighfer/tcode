import { useEffect, useState } from "react";
import type { ExtensionAuditEntry } from "@tcode/shared/extension-host";
import { logger } from "@/logger.js";
import {
  useExtensionGrantsService,
  useExtensionGrantsState,
} from "@/extension-slots/adapters/useExtensionGrants.js";

/**
 * 「最近操作」：读该插件最近的审计行。授权状态（rev）变化时重新读：P3a 的审计行只有授权与撤销，
 * 都会改变授权状态，所以不需要轮询。
 */
export function useExtensionRecentActions(pluginId: string): ExtensionAuditEntry[] | null {
  const service = useExtensionGrantsService();
  const rev = useExtensionGrantsState((state) => state.snapshot?.rev ?? null);
  const [result, setResult] = useState<{
    pluginId: string;
    entries: ExtensionAuditEntry[];
  } | null>(null);
  useEffect(() => {
    if (!service || rev === null) return;
    let cancelled = false;
    void service.getRecentActions({ pluginId, limit: 10 }).then(
      ({ entries }) => {
        if (!cancelled) setResult({ pluginId, entries });
      },
      (error: unknown) => {
        logger.lifecycle.warn("[extension-slots] recent actions failed", {
          pluginId,
          name: error instanceof Error ? error.name : typeof error,
        });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [pluginId, rev, service]);
  // rev 换了、新结果还没到时沿用同一插件的上一份，避免列表闪空；换了插件不沿用。
  return result?.pluginId === pluginId ? result.entries : null;
}
