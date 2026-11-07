import { useState } from "react";
import {
  TID_SETTINGS_WEB_FETCH_PRIVATE_NETWORK_SWITCH,
  TID_SETTINGS_WEB_FETCH_SWITCH,
  TID_SETTINGS_WEB_SEARCH_SWITCH,
} from "@tcode/shared";
import { Switch } from "@/components/ui/switch.js";
import { toast } from "@/components/ui/toast.js";
import { useSettings } from "@/hooks/useSettingService.js";
import { useTCodeIntl } from "@/i18n/IntlProvider.js";
import { logger } from "@/logger.js";
import { SettingsRow } from "@/settings/SettingsPageParts.js";

type WebToolSettingKey = "webFetchEnabled" | "webFetchPrivateNetworkEnabled" | "webSearchEnabled";

interface WebToolSettingItem {
  key: WebToolSettingKey;
  labelId: string;
  descriptionId: string;
  testId: string;
  /** 依赖的开关；它没有开启时本项不可操作，但保留自己的取值。 */
  requires?: WebToolSettingKey;
}

/** 联网工具与设置项一一对应；开关只影响之后创建或恢复的会话，内网开关只在网页抓取开启时可操作。 */
const WEB_TOOL_SETTINGS: readonly WebToolSettingItem[] = [
  {
    key: "webFetchEnabled",
    labelId: "settings.webFetch",
    descriptionId: "settings.webFetchDescription",
    testId: TID_SETTINGS_WEB_FETCH_SWITCH,
  },
  {
    key: "webFetchPrivateNetworkEnabled",
    labelId: "settings.webFetchPrivateNetwork",
    descriptionId: "settings.webFetchPrivateNetworkDescription",
    testId: TID_SETTINGS_WEB_FETCH_PRIVATE_NETWORK_SWITCH,
    requires: "webFetchEnabled",
  },
  {
    key: "webSearchEnabled",
    labelId: "settings.webSearch",
    descriptionId: "settings.webSearchDescription",
    testId: TID_SETTINGS_WEB_SEARCH_SWITCH,
  },
];

export function WebToolsSettings() {
  const { intl } = useTCodeIntl();
  const { settings, update } = useSettings();
  const [savingKey, setSavingKey] = useState<WebToolSettingKey | null>(null);
  const setEnabled = async (key: WebToolSettingKey, enabled: boolean) => {
    setSavingKey(key);
    try {
      await update({ [key]: enabled });
    } catch (error) {
      logger.warn("[settings] 更新联网工具开关失败", { error: String(error), key });
      toast(intl.formatMessage({ id: "settings.webTools.saveError" }));
    } finally {
      setSavingKey(null);
    }
  };

  return (
    <>
      {WEB_TOOL_SETTINGS.map(({ key, labelId, descriptionId, testId, requires }) => (
        <SettingsRow
          key={key}
          label={intl.formatMessage({ id: labelId })}
          description={intl.formatMessage({ id: descriptionId })}
          control={
            <Switch
              checked={settings?.[key] === true}
              disabled={
                savingKey !== null ||
                !settings ||
                (requires !== undefined && settings[requires] !== true)
              }
              data-testid={testId}
              aria-label={intl.formatMessage({ id: labelId })}
              onCheckedChange={(enabled) => {
                void setEnabled(key, enabled);
              }}
            />
          }
        />
      ))}
    </>
  );
}
