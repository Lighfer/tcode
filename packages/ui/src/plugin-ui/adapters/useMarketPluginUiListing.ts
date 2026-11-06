import { useEffect, useMemo, useRef, useState } from "react";
import { isRemoteWorkspaceIdentity } from "@tcode/shared";
import { useOptionalPlatform } from "@/hooks/usePlatform.js";
import { useWorkspaceServices } from "@/hooks/useWorkspaceServices.js";
import { logger } from "@/logger.js";

const EMPTY: ReadonlySet<string> = new Set();
/** 市场的只读面板声明投影；启停/安装事实变化后重读，点击时仍须按已启用清单再次校验。 */
export function useMarketPluginUiListing(input: {
  workspacePath?: string | null;
  workspaceIdentity?: string;
  enabled: boolean;
  revision: string;
}): ReadonlySet<string> {
  const platform = useOptionalPlatform();
  const services = useWorkspaceServices(input.workspacePath, undefined, input.workspaceIdentity);
  const bridge = services.pluginUiBridgeService;
  const key = input.workspaceIdentity?.trim() || input.workspacePath || "";
  const enabled =
    input.enabled &&
    Boolean(platform?.pluginSandbox) &&
    !isRemoteWorkspaceIdentity(input.workspaceIdentity ?? "");
  const context = useMemo(
    () => ({ bridge, key, enabled, revision: input.revision }),
    [bridge, key, enabled, input.revision],
  );
  const current = useRef(context);
  current.current = context;
  const [result, setResult] = useState<{
    context: typeof context;
    ids: ReadonlySet<string>;
  } | null>(null);
  useEffect(() => {
    if (!enabled || !bridge || !input.workspacePath) return;
    let active = true;
    void bridge
      .listSurfaces({
        workspacePath: input.workspacePath,
        workspaceIdentity: input.workspaceIdentity,
        includeDisabled: true,
      })
      .then((surfaces) => {
        if (active && current.current === context)
          setResult({ context, ids: new Set(surfaces.map((surface) => surface.pluginId)) });
      })
      .catch((cause: unknown) => {
        if (!active || current.current !== context) return;
        logger.warn("[plugins] 读取面板声明失败", {
          error: cause instanceof Error ? cause.message : String(cause),
        });
      });
    return () => {
      active = false;
    };
  }, [bridge, context, enabled, input.workspaceIdentity, input.workspacePath]);
  return result?.context === context ? result.ids : EMPTY;
}
