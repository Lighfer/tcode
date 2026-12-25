import { useEffect, useMemo, useRef } from "react";
import type { DynamicWorkflowMode } from "@tcode/shared";
import type { ITCodeAgentService } from "@tcode/services";
import { useServices } from "./useServices.js";
import { useSettings } from "./useSettingService.js";
import { logger } from "@/logger.js";
import {
  useDynamicWorkflowAvailabilityStore,
  type DynamicWorkflowAvailabilitySnapshot,
} from "@/store/dynamicWorkflowAvailabilityStore.js";
import { useTCodeSessionStore } from "@/store/tcodeSessionStore.js";

/**
 * 读动态工作流灰度快照。
 * 只读，不触发请求：取数由 Root 里的 loader 唯一负责。
 */
export function useDynamicWorkflowAvailability(): DynamicWorkflowAvailabilitySnapshot {
  const status = useDynamicWorkflowAvailabilityStore((state) => state.status);
  const enabled = useDynamicWorkflowAvailabilityStore((state) => state.enabled);
  const config = useDynamicWorkflowAvailabilityStore((state) => state.config);
  return useMemo(() => ({ status, enabled, config }), [config, enabled, status]);
}

/**
 * 读取 Host 提供的随包工作流能力；不依赖官方套餐或另发网络请求。
 */
export function useDynamicWorkflowAvailabilityLoader(): void {
  const { tcodeAgentService } = useServices();
  const ensureLoaded = useDynamicWorkflowAvailabilityStore((state) => state.ensureLoaded);
  useEffect(() => {
    void ensureLoaded(tcodeAgentService);
  }, [ensureLoaded, tcodeAgentService]);
  const { settings, loading } = useSettings();
  useDynamicWorkflowUserModeSync({
    settingsLoaded: !loading,
    userMode: settings?.dynamicWorkflowMode,
    tcodeAgentService,
  });
}

/**
 * 用户选择变化后的同步（docs/dynamic-workflow/launch.md「The user's choice」），挂在 Root 里一次。
 * 设置文件是选择的唯一来源；任何窗口写入后，共享设置广播让每个窗口的 Root 都读到新值，
 * 各自通知本窗口的 Host（转发给远程 Host、排队重发 CLI 策略），Host 记下选择即返回，随后作废各
 * workspace 的草稿预热会话与 slash 目录、重读快照；不等 CLI 应答，CLI 正忙时界面也不会停在旧模式。
 *   - 首次读到的值只是基线：启动时 Host 自己会读设置文件，不需要信号；
 *   - 多次变化串行：上一轮「信号 → 重读」完成后才开始下一轮，慢的重读不会盖掉新结果；
 *   - Host 同步失败仍重读：快照以 Host 当前算出的结果为准。
 */
export async function syncDynamicWorkflowUserModeChange(params: {
  userMode: DynamicWorkflowMode | undefined;
  tcodeAgentService: ITCodeAgentService;
  reload: (service: ITCodeAgentService) => Promise<void>;
}): Promise<void> {
  const { userMode, tcodeAgentService, reload } = params;
  try {
    await tcodeAgentService.syncDynamicWorkflowUserMode(userMode ? { mode: userMode } : {});
  } catch (error) {
    logger.warn("[dynamic-workflow] 用户选择同步到 Host 失败", {
      error: error instanceof Error ? error.message : String(error),
    });
  }
  // 必须排在 Host 同步之后：Host 返回前已把策略重发排进每个 CLI 的队列，作废后草稿发出的
  // 重建 create 与目录重读会在 Host 侧等这条队列（launch.md「When it takes effect」）。
  // 同步失败也作废：本机 Host 每次创建都读设置文件，重建拿到的仍是当前选择。
  useTCodeSessionStore.getState().invalidateDraftsForDynamicWorkflowModeChange();
  logger.info("[dynamic-workflow] 模式变化，草稿预热会话与 slash 目录已作废", {
    userMode: userMode ?? null,
  });
  await reload(tcodeAgentService);
}

export function useDynamicWorkflowUserModeSync(params: {
  settingsLoaded: boolean;
  userMode: DynamicWorkflowMode | undefined;
  tcodeAgentService: ITCodeAgentService;
}): void {
  const { settingsLoaded, userMode, tcodeAgentService } = params;
  const reload = useDynamicWorkflowAvailabilityStore((state) => state.reload);
  const observedRef = useRef<{ userMode: DynamicWorkflowMode | undefined } | null>(null);
  const chainRef = useRef<Promise<void>>(Promise.resolve());
  useEffect(() => {
    if (!settingsLoaded) return;
    const observed = observedRef.current;
    observedRef.current = { userMode };
    if (observed === null || observed.userMode === userMode) return;
    chainRef.current = chainRef.current.then(() =>
      syncDynamicWorkflowUserModeChange({ userMode, tcodeAgentService, reload }),
    );
  }, [reload, settingsLoaded, userMode, tcodeAgentService]);
}
