import { useCallback, useEffect, useRef, useState } from "react";
import type { ISkillsService } from "@tcode/services";
import type { HubSkillMarketView } from "@tcode/shared/hub-skills";
import { useTCodeIntl } from "@/i18n/IntlProvider.js";

export function useHubSkills(service: ISkillsService, open: boolean, onChanged: () => void) {
  const { intl } = useTCodeIntl();
  const [view, setView] = useState<HubSkillMarketView | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const generation = useRef(0);
  const reload = useCallback(async () => {
    const current = ++generation.current;
    setError("");
    try {
      const value = await service.listHubMarket();
      if (current === generation.current) {
        setView(value);
        if (value.unavailable) setError(intl.formatMessage({ id: "hub.skills.offline" }));
      }
    } catch {
      if (current === generation.current)
        setError(intl.formatMessage({ id: "hub.skills.readFailed" }));
    }
  }, [service, intl]);
  useEffect(() => {
    if (open) void reload();
    return () => {
      generation.current++;
    };
  }, [open, reload]);
  const mutate = async (id: string, sha256?: string) => {
    if (busy) return;
    setBusy(id);
    setError("");
    try {
      if (sha256) await service.installHubSkill(id, sha256);
      else await service.removeHubSkill(id);
      await reload();
      onChanged();
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : intl.formatMessage({ id: "hub.skills.operationFailed" }),
      );
    } finally {
      setBusy(null);
    }
  };
  return { view, error, busy, reload, mutate };
}
