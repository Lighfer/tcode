import { useRef, useState } from "react";
import { normalizePluginPageNetworkOrigin } from "@tcode/shared/mcp-apps";
import { useSettings } from "@/hooks/useSettingService.js";
import { usePlatform } from "@/hooks/usePlatform.js";
import { useTCodeIntl } from "@/i18n/IntlProvider.js";
import { Button } from "@/components/ui/button.js";
import { Switch } from "@/components/ui/switch.js";
import { SettingsGroupCard, SettingsRow } from "@/settings/SettingsPageParts.js";

/** 设置是唯一事实源；本组件只持有未保存的允许列表与开关草稿。 */
export function PluginPageNetworkSetting() {
  const { settings, loading, update } = useSettings();
  const platform = usePlatform();
  const { intl } = useTCodeIntl();
  const t = (id: string) => intl.formatMessage({ id: `settings.pluginPageNetwork.${id}` });
  const [draft, setDraft] = useState<{ enabled: boolean; domains: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const running = useRef(false);
  const available = typeof platform.pluginSandbox?.refreshNetworkPolicy === "function";
  const value = draft ?? {
    enabled: settings?.pluginPageNetworkEnabled === true,
    domains: (settings?.pluginPageNetworkAllowedDomains ?? []).join("\n"),
  };
  const save = async () => {
    if (running.current || loading || !available) return;
    const entered = value.domains
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    const origins = entered.map(normalizePluginPageNetworkOrigin);
    if (origins.some((origin) => origin === null) || (value.enabled && origins.length === 0)) {
      setError(t("invalid"));
      return;
    }
    running.current = true;
    setBusy(true);
    setError(null);
    try {
      await update({
        pluginPageNetworkEnabled: value.enabled,
        pluginPageNetworkAllowedDomains: [
          ...new Set(origins.filter((origin): origin is string => origin !== null)),
        ],
      });
      await platform.pluginSandbox!.refreshNetworkPolicy!();
      setDraft(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      running.current = false;
      setBusy(false);
    }
  };
  return (
    <SettingsGroupCard>
      <SettingsRow
        label={t("title")}
        description={t("description")}
        control={
          <Switch
            aria-label={t("title")}
            checked={value.enabled}
            disabled={loading || busy || !available}
            onCheckedChange={(enabled) => setDraft({ ...value, enabled })}
          />
        }
      />
      <div className="flex min-w-0 flex-col gap-2 p-4">
        <label className="text-ui-base" htmlFor="plugin-page-network-origins">
          {t("domains")}
        </label>
        <textarea
          id="plugin-page-network-origins"
          className="min-h-24 w-full resize-y rounded-md border border-border bg-background p-2 text-ui-base"
          value={value.domains}
          disabled={loading || busy || !available}
          placeholder="http://mcp.intranet.example:8080"
          aria-describedby="plugin-page-network-help"
          onChange={(event) => setDraft({ ...value, domains: event.target.value })}
        />
        <p id="plugin-page-network-help" className="text-ui-sm text-foreground-subtle">
          {t("help")}
        </p>
        {!available ? (
          <p role="status" className="text-ui-sm text-foreground-subtle">
            {t("unavailable")}
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="break-words text-ui-sm text-destructive">
            {error}
          </p>
        ) : null}
        <Button
          className="self-start"
          disabled={loading || busy || !draft || !available}
          onClick={() => void save()}
        >
          {busy ? t("saving") : t("save")}
        </Button>
      </div>
    </SettingsGroupCard>
  );
}
