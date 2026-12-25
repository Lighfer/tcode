import { useCallback, useMemo, useState } from "react";
import { ChevronDown, Laptop, Monitor } from "lucide-react";
import type { IServiceAccessor } from "@tcode/services";
import { buildRemoteEnvironmentKey } from "@tcode/shared";
import { Alert, AlertDescription } from "@/components/ui/alert.js";
import { Button } from "@/components/ui/button.js";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu.js";
import { ServiceProvider } from "@/hooks/useServices.js";
import { updateSettingsAndRefreshSnapshot, useSettings } from "@/hooks/useSettingService.js";
import { useBaseWorkspaceServices } from "@/hooks/useWorkspaceServices.js";
import { useTCodeIntl } from "@/i18n/IntlProvider.js";
import { formatRemoteWorkspaceHeaderHostLabel } from "@/lib/remoteWorkspaceHistory.js";
import { runUserActionAsync } from "@/lib/userActionTelemetry.js";
import { logger } from "@/logger.js";
import { MemorySettingsSection } from "@/settings/MemorySettingsSection.js";
import { useRemoteWorkspaceSessionStore } from "@/store/remoteWorkspaceSessionStore.js";

interface MemoryDeviceEntry {
  key: string;
  label: string;
  isLocal: boolean;
  services: IServiceAccessor;
}

function MemoryDeviceSettings({
  services,
  device,
  isDesktop,
  workspaceDisplayNames,
}: {
  services: IServiceAccessor;
  device: MemoryDeviceEntry;
  isDesktop: boolean;
  workspaceDisplayNames: readonly string[];
}) {
  const { intl } = useTCodeIntl();
  const { settings, loading, error, refresh } = useSettings({ services });
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const onMemoryEnabledChange = useCallback(
    async (enabled: boolean) => {
      setSaving(true);
      setSaveError(null);
      try {
        await runUserActionAsync({
          input: { featureId: "settings.memory", action: "toggle_memory", trigger: "switch" },
          operation: async () => {
            // 每设备记忆开关必须写入所选设备对应的 settingService，避免远端与本机相互覆盖。
            await updateSettingsAndRefreshSnapshot({
              settingService: services.settingService,
              patch: { memoryEnabled: enabled },
            });
            if (device.isLocal) {
              await services.onboardingRecordService
                ?.updateRecordPreferences({ memoryEnabled: enabled })
                .catch((cause: unknown) =>
                  logger.warn("[memory-settings] 回写引导记录失败", {
                    error: cause instanceof Error ? cause.message : String(cause),
                  }),
                );
            }
          },
          completed: {
            resultSource: "shared_settings",
            stateAfter: enabled ? "enabled" : "disabled",
          },
          failureStage: "settings_commit",
        });
      } catch (cause) {
        const message = cause instanceof Error ? cause.message : String(cause);
        setSaveError(message);
        logger.warn("[memory-settings] 保存设备记忆开关失败", {
          deviceKey: device.key,
          error: message,
        });
      } finally {
        setSaving(false);
      }
    },
    [device, services],
  );

  const onManagedSystemRoleEnabledChange = useCallback(
    async (enabled: boolean) => {
      await runUserActionAsync({
        input: {
          featureId: "settings.memory",
          action: "toggle_managed_system_role",
          trigger: "switch",
        },
        operation: () =>
          updateSettingsAndRefreshSnapshot({
            settingService: services.settingService,
            patch: { managedSystemRoleEnabled: enabled },
          }),
        completed: {
          resultSource: "shared_settings",
          stateAfter: enabled ? "enabled" : "disabled",
        },
        failureStage: "settings_commit",
      });
    },
    [services.settingService],
  );

  const readError = error instanceof Error ? error.message : error ? String(error) : null;

  return (
    <div className="space-y-6">
      {readError || saveError ? (
        <Alert data-testid="settings-memory-error">
          <AlertDescription>{readError || saveError}</AlertDescription>
          {readError ? (
            <Button variant="outline" onClick={() => void refresh()}>
              {intl.formatMessage({ id: "common.retry" })}
            </Button>
          ) : null}
        </Alert>
      ) : null}
      {settings ? (
        <MemorySettingsSection
          managedSystemRoleEnabled={settings.managedSystemRoleEnabled === true}
          memoryEnabled={settings.memoryEnabled === true}
          memoryService={services.memoryService}
          settingService={services.settingService}
          onManagedSystemRoleEnabledChange={onManagedSystemRoleEnabledChange}
          onMemoryEnabledChange={onMemoryEnabledChange}
          disabled={loading || saving || Boolean(readError)}
          projectMemoryViewerAvailable={isDesktop && device.isLocal}
          remoteDevice={!device.isLocal}
          workspaceDisplayNames={workspaceDisplayNames}
        />
      ) : null}
    </div>
  );
}

/**
 * 记忆设置入口：本机始终绑定 base host，桌面端连接了远端主机时允许按主机分别切换记忆开关。
 */
export function MemorySettingsPage({
  isDesktop,
  workspaceDisplayNames,
}: {
  workspacePath?: string | null;
  workspaceIdentity?: string | null;
  isDesktop: boolean;
  workspaceDisplayNames: readonly string[];
}) {
  const { intl } = useTCodeIntl();
  const localServices = useBaseWorkspaceServices();
  const sessionsById = useRemoteWorkspaceSessionStore((state) => state.sessionsById);
  const devices = useMemo<MemoryDeviceEntry[]>(() => {
    const localDevice: MemoryDeviceEntry = {
      key: "local",
      label: intl.formatMessage({ id: "settings.plugin.scope.user" }),
      isLocal: true,
      services: localServices,
    };
    if (!isDesktop) {
      return [localDevice];
    }
    const seen = new Set<string>();
    const remotes: MemoryDeviceEntry[] = [];
    for (const session of Object.values(sessionsById)) {
      // 混合工作区的普通设置来自本机。没有独立设备入口时，不能用本机开关冒充远端。
      const settingService = session.services.deviceSettingService;
      if (!settingService) continue;
      const hostLabel = session.target
        ? formatRemoteWorkspaceHeaderHostLabel(session.target)
        : session.sessionId;
      const hostKey = session.target
        ? buildRemoteEnvironmentKey(session.target)
        : session.sessionId;
      if (seen.has(hostKey)) continue;
      seen.add(hostKey);
      remotes.push({
        key: `remote:${hostKey}`,
        label: hostLabel,
        isLocal: false,
        services: { ...session.services, settingService },
      });
    }
    return [localDevice, ...remotes];
  }, [intl, isDesktop, localServices, sessionsById]);

  const [selectedKey, setSelectedKey] = useState("local");
  const activeDevice = devices.find((item) => item.key === selectedKey) ?? devices[0];
  if (!activeDevice) {
    return null;
  }

  return (
    <div className="space-y-6">
      {isDesktop && devices.length > 1 ? (
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="outline"
                size="default"
                data-testid="settings-memory-device-trigger"
                className="rounded-full"
              >
                {activeDevice.isLocal ? (
                  <Monitor className="size-4" aria-hidden="true" />
                ) : (
                  <Laptop className="size-4" aria-hidden="true" />
                )}
                <span className="max-w-48 truncate">{activeDevice.label}</span>
                <ChevronDown className="size-4 text-foreground-subtlest" aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-64 max-w-[calc(100vw-2rem)]">
              <DropdownMenuRadioGroup value={activeDevice.key} onValueChange={setSelectedKey}>
                {devices.map((device) => (
                  <DropdownMenuRadioItem key={device.key} value={device.key}>
                    <span className="truncate">{device.label}</span>
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      ) : null}
      <ServiceProvider services={activeDevice.services} key={activeDevice.key}>
        <MemoryDeviceSettings
          services={activeDevice.services}
          device={activeDevice}
          isDesktop={isDesktop}
          workspaceDisplayNames={workspaceDisplayNames}
        />
      </ServiceProvider>
    </div>
  );
}
