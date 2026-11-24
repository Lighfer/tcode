import { useEffect, useMemo, useRef, useState } from "react";
import type { DeviceSyncState } from "@tcode/shared";
import { Button } from "@/components/ui/button.js";
import { useServices } from "@/hooks/useServices.js";
import { useSettings } from "@/hooks/useSettingService.js";
import { useTCodeIntl } from "@/i18n/IntlProvider.js";
import { getRemoteWorkspaceSessionEntries } from "@/lib/remoteWorkspaceHistory.js";
import { logger } from "@/logger.js";
import { useRemoteWorkspaceSessionStore } from "@/store/remoteWorkspaceSessionStore.js";
import { useTabStore } from "@/store/TabStoreProvider.js";
import { isWorkspaceTab } from "@/store/tabStore.js";
import { projectDataSyncDevices } from "../domain/devices.js";
import { DataSyncDialog } from "./DataSyncDialog.js";
import { useDataSyncResultVersion, useOpenDataSyncDialog } from "./DataSyncDialogProvider.js";

/** 本机设置页只投影历史、连接与结果；分类导入与模型写入仍归原服务/Host所有。 */
export function DataSyncSection() {
  const resultVersion = useDataSyncResultVersion();
  const openDialog = useOpenDataSyncDialog();
  const { intl, locale } = useTCodeIntl();
  const services = useServices();
  const { settings, loading, error } = useSettings();
  const bindings = useRemoteWorkspaceSessionStore((state) => state.sessionIdByWorkspaceIdentity);
  const sessions = useRemoteWorkspaceSessionStore((state) => state.sessionsById);
  const tabs = useTabStore((state) => state.tabs);
  const workspaceTabs = useMemo(() => tabs.filter(isWorkspaceTab), [tabs]);
  const devices = useMemo(
    () =>
      projectDataSyncDevices(
        settings ? getRemoteWorkspaceSessionEntries(settings) : [],
        bindings,
        sessions,
      ),
    [settings, bindings, sessions],
  );
  const [selected, setSelected] = useState<(typeof devices)[number] | null>(null);
  const [states, setStates] = useState<Record<string, DeviceSyncState>>({});
  const [stateError, setStateError] = useState(false);
  const stateService = services.deviceSyncStateService;
  const currentService = useRef(stateService);
  currentService.current = stateService;
  useEffect(() => {
    let active = true;
    setStates({});
    setStateError(false);
    if (stateService)
      void stateService.getDeviceSyncStates().then(
        (result) => {
          if (active && currentService.current === stateService) setStates(result);
        },
        () => {
          if (active && currentService.current === stateService) setStateError(true);
        },
      );
    return () => {
      active = false;
    };
  }, [stateService, resultVersion]);
  const liveSelected = selected ? devices.find((device) => device.key === selected.key) : undefined;
  const session = liveSelected?.session;
  // 断连期间保留打开时的真实连接ID用于失效守卫，不退回本机；重连后采用新连接代际。
  const openedSession = session ?? selected?.session;
  return (
    <div className="flex flex-col gap-4">
      <p className="text-ui-base text-foreground-subtle">
        {intl.formatMessage({ id: "remoteSync.description" })}
      </p>
      {loading ? <p>{intl.formatMessage({ id: "common.loading" })}</p> : null}
      {error || stateError ? (
        <p role="alert" className="text-ui-sm text-destructive">
          {intl.formatMessage({ id: "remoteSync.targets.loadFailed" })}
        </p>
      ) : null}
      {!loading && !error && devices.length === 0 ? (
        <p className="text-ui-base text-foreground-subtle">
          {intl.formatMessage({ id: "remoteSync.targets.empty" })}
        </p>
      ) : null}
      {devices.map((device) => {
        const result = device.hostIdentity ? states[device.hostIdentity] : undefined;
        return (
          <div
            key={device.key}
            className="flex min-w-0 items-center justify-between gap-4 border-b border-border py-3"
          >
            <div className="min-w-0">
              <div className="truncate text-ui-base font-medium">{device.name}</div>
              <div className="truncate text-ui-sm text-foreground-subtle">{device.description}</div>
              {result ? (
                <div className="text-ui-xs text-foreground-subtle">
                  {intl.formatMessage({ id: `remoteSync.result.${result.lastResult}` })} ·{" "}
                  {new Date(result.lastSyncAt).toLocaleString(locale, {
                    year: "numeric",
                    month: "short",
                    day: "numeric",
                    hour: "numeric",
                    minute: "numeric",
                  })}
                </div>
              ) : null}
            </div>
            <Button
              variant="secondary"
              size="sm"
              disabled={!device.session}
              onClick={() => {
                if (!device.session) return;
                if (openDialog) {
                  openDialog({
                    device: {
                      key: device.key,
                      hostIdentity: device.hostIdentity,
                      name: device.name,
                      description: device.description,
                      remoteKind: device.remoteKind,
                      remoteSessionId: device.session.sessionId,
                    },
                  });
                  return;
                }
                setSelected(device);
              }}
            >
              {intl.formatMessage({
                id: device.session ? "remoteSync.title" : "remoteSync.targets.offline",
              })}
            </Button>
          </div>
        );
      })}
      {selected && openedSession ? (
        <DataSyncDialog
          key={selected.key}
          open
          device={{ ...selected, remoteSessionId: openedSession.sessionId }}
          online={Boolean(session)}
          sourceServices={services}
          targetServices={session?.services}
          workspaceTabs={workspaceTabs}
          onOpenChange={(open) => {
            if (!open) setSelected(null);
          }}
          onPushFinished={async (result) => {
            if (!stateService || !selected.hostIdentity) return;
            try {
              const saved = await stateService.recordDeviceSyncResult({
                hostIdentity: selected.hostIdentity,
                result,
              });
              if (currentService.current === stateService)
                setStates((current) => ({ ...current, [selected.hostIdentity!]: saved }));
            } catch (cause) {
              if (currentService.current === stateService) setStateError(true);
              logger.warn("[DataSync] 保存同步结果失败", {
                error: cause instanceof Error ? cause.message : String(cause),
              });
            }
          }}
        />
      ) : null}
    </div>
  );
}
