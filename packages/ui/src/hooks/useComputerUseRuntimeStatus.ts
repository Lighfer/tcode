// 设置页「电脑控制」的运行时状态（Windows 本机）。
// 约定见 settings/computerUseRuntimeStatus.spec.md：事实来源是 Host 的有效运行时解析，
// 这里只持有最近一次投影；事件驱动，只在进入页面、工作区或插件状态变化、手动重新检测时各查一次，不轮询。
import { useCallback, useEffect, useRef, useState } from "react";
import {
  createComputerUseRuntimeStatusQuery,
  IDLE_COMPUTER_USE_RUNTIME_STATUS,
  type ComputerUseRuntimeStatusQuery,
  type ComputerUseRuntimeStatusSnapshot,
} from "@/lib/computerUseRuntimeStatusQuery.js";
import { logger } from "@/logger.js";
import { useOptionalServices } from "./useServices.js";

export function useComputerUseRuntimeStatus(input: {
  workspacePath: string | null | undefined;
  workspaceIdentity?: string;
  /** 随插件版本、安装包状态等变化；变化即视为新的查询上下文，旧提示立即清除并重新查询。 */
  refreshKey: string;
}): ComputerUseRuntimeStatusSnapshot & { recheck: () => void } {
  const { workspacePath, workspaceIdentity, refreshKey } = input;
  // cuaPermissionService 在远端 host 上不存在；缺失时不查询，也不展示任何提示。
  const cuaPermissionService = useOptionalServices()?.cuaPermissionService;
  const [snapshot, setSnapshot] = useState<ComputerUseRuntimeStatusSnapshot>(
    IDLE_COMPUTER_USE_RUNTIME_STATUS,
  );
  const queryRef = useRef<ComputerUseRuntimeStatusQuery | null>(null);

  useEffect(() => {
    if (!workspacePath || !cuaPermissionService) return;
    const query = createComputerUseRuntimeStatusQuery({
      load: () => cuaPermissionService.getRuntimeStatus(workspacePath, workspaceIdentity),
      onSnapshot: setSnapshot,
      onError: (error) =>
        logger.warn("[computer-use] 运行时状态查询失败", {
          error: error instanceof Error ? error.message : String(error),
        }),
    });
    queryRef.current = query;
    query.run();
    return () => {
      query.dispose();
      if (queryRef.current === query) queryRef.current = null;
    };
  }, [cuaPermissionService, workspacePath, workspaceIdentity, refreshKey]);

  const recheck = useCallback(() => {
    queryRef.current?.run();
  }, []);

  const active = Boolean(workspacePath && cuaPermissionService);
  return { ...(active ? snapshot : IDLE_COMPUTER_USE_RUNTIME_STATUS), recheck };
}
