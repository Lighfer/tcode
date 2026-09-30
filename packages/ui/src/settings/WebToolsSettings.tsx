import { useState } from "react";
import { TID_SETTINGS_WEB_FETCH_SWITCH, TID_SETTINGS_WEB_SEARCH_SWITCH } from "@tcode/shared";
import { Switch } from "@/components/ui/switch.js";
import { toast } from "@/components/ui/toast.js";
import { useSettings } from "@/hooks/useSettingService.js";
import { useTCodeIntl } from "@/i18n/IntlProvider.js";
import { logger } from "@/logger.js";
import { SettingsRow } from "@/settings/SettingsPageParts.js";

/** 联网工具与设置项一一对应；开关只影响之后创建或恢复的会话是否注册该工具。 */
const WEB_TOOL_SETTINGS = [
  {
    key: "webFetchEnabled",
    labelId: "settings.webFetch",
    descriptionId: "settings.webFetchDescription",
    testId: TID_SETTINGS_WEB_FETCH_SWITCH,
  },
  {
    key: "webSearchEnabled",
    labelId: "settings.webSearch",
    descriptionId: "settings.webSearchDescription",
    testId: TID_SETTINGS_WEB_SEARCH_SWITCH,
  },
] as const;

type WebToolSettingKey = (typeof WEB_TOOL_SETTINGS)[number]["key"];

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
      {WEB_TOOL_SETTINGS.map(({ key, labelId, descriptionId, testId }) => (
        <SettingsRow
          key={key}
          label={intl.formatMessage({ id: labelId })}
          description={intl.formatMessage({ id: descriptionId })}
          control={
            <Switch
              checked={settings?.[key] === true}
              disabled={savingKey !== null || !settings}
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
