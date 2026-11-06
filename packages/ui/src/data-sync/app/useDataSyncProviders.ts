import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { IServiceAccessor, ProviderProvisioningLaneStatus } from "../contract.js";
import { toDataSyncProviderRows, type DataSyncProviderRow } from "../domain/providers.js";
import { useOptionalPlatform } from "@/hooks/usePlatform.js";
import { logger } from "@/logger.js";

export type DataSyncProvidersList =
  | { phase: "loading" }
  | { phase: "ready"; rows: DataSyncProviderRow[] }
  | { phase: "error" };
export type DataSyncProvisioningView =
  | { phase: "loading" | "error" | "unavailable" }
  | { phase: "ready"; status: ProviderProvisioningLaneStatus };
export interface DataSyncProvidersState {
  list: DataSyncProvidersList;
  provisioning: DataSyncProvisioningView;
  retrying: boolean;
  retryAvailable: boolean;
  retry(): void;
}

/** Personal只读投影与原Main lane状态；不读取凭据通道、不创建同步链或保存另一份lane。 */
export function useDataSyncProviders(params: {
  sourceServices: IServiceAccessor | undefined;
  remoteSessionId: string;
  online: boolean;
}): DataSyncProvidersState {
  const platform = useOptionalPlatform();
  const providerSettings = params.sourceServices?.providerSettingsService;
  const target = useMemo(
    () => ({ id: params.remoteSessionId, platform, providerSettings }),
    [params.remoteSessionId, platform, providerSettings],
  );
  const currentTarget = useRef(target);
  currentTarget.current = target;
  const generation = useRef(0);
  const requestSeq = useRef(0);
  const [list, setList] = useState<DataSyncProvidersList>({ phase: "loading" });
  const [provisioning, setProvisioning] = useState<DataSyncProvisioningView>({ phase: "loading" });
  const [retrying, setRetrying] = useState(false);
  const applyStatus = useCallback(
    (
      attempt: number,
      requestedTarget: typeof target,
      request: () => Promise<ProviderProvisioningLaneStatus>,
    ) => {
      const sequence = ++requestSeq.current;
      const isCurrent = () =>
        generation.current === attempt &&
        currentTarget.current === requestedTarget &&
        sequence === requestSeq.current;
      return request().then(
        (status) => {
          if (!isCurrent()) return undefined;
          setProvisioning({ phase: "ready", status });
          return status;
        },
        (cause: unknown) => {
          if (isCurrent()) setProvisioning({ phase: "error" });
          logger.warn("[DataSync] 读取模型同步状态失败", {
            error: cause instanceof Error ? cause.message : String(cause),
          });
          return undefined;
        },
      );
    },
    [],
  );

  useEffect(() => {
    const attempt = ++generation.current;
    setList({ phase: "loading" });
    setProvisioning({ phase: "loading" });
    setRetrying(false);
    if (providerSettings) {
      void providerSettings.getView().then(
        (view) => {
          if (generation.current === attempt && currentTarget.current === target)
            setList({ phase: "ready", rows: toDataSyncProviderRows(view) });
        },
        (cause: unknown) => {
          if (generation.current === attempt && currentTarget.current === target)
            setList({ phase: "error" });
          logger.warn("[DataSync] 读取本机模型配置失败", {
            error: cause instanceof Error ? cause.message : String(cause),
          });
        },
      );
    } else setList({ phase: "error" });
    if (!platform?.getRemoteProviderProvisioningStatus) {
      // 缺少平台能力与真实不存在lane不同，不能把未实现接口伪装成空成功。
      setProvisioning({ phase: "unavailable" });
    } else {
      void applyStatus(attempt, target, () =>
        platform.getRemoteProviderProvisioningStatus!({ remoteSessionId: target.id }),
      ).then((status) => {
        if (
          status?.lane === "present" &&
          status.running &&
          generation.current === attempt &&
          currentTarget.current === target
        )
          void applyStatus(attempt, target, () =>
            platform.getRemoteProviderProvisioningStatus!({
              remoteSessionId: target.id,
              waitForIdle: true,
            }),
          );
      });
    }
    return () => {
      generation.current += 1;
    };
  }, [applyStatus, params.online, platform, providerSettings, target]);

  const retry = useCallback(() => {
    if (!params.online || !platform?.retryRemoteProviderProvisioning) return;
    const attempt = generation.current;
    setRetrying(true);
    void applyStatus(attempt, target, () =>
      platform.retryRemoteProviderProvisioning!({ remoteSessionId: target.id }),
    ).finally(() => {
      if (generation.current === attempt && currentTarget.current === target) setRetrying(false);
    });
  }, [applyStatus, params.online, platform, target]);
  return {
    list,
    provisioning,
    retrying,
    retryAvailable: Boolean(platform?.retryRemoteProviderProvisioning),
    retry,
  };
}
