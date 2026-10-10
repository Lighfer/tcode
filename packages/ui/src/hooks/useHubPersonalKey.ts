import { useEffect, useState } from "react";
import { useServices } from "./useServices.js";
import { useTCodeIntl } from "@/i18n/IntlProvider.js";

export function useHubPersonalKey(providerId: string) {
  const { intl } = useTCodeIntl();
  const { providerSettingsService: service } = useServices();
  const [configured, setConfigured] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    void service
      .getHubPersonalKeyStatus(providerId)
      .then((value) => {
        if (active) setConfigured(value.configured);
      })
      .catch(() => {
        if (active) setError(intl.formatMessage({ id: "hub.key.readFailed" }));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [providerId, service, intl]);
  const save = async (key: string | null) => {
    setLoading(true);
    setError("");
    try {
      await service.saveHubPersonalKey(providerId, key);
      setConfigured(Boolean(key?.trim()));
      return true;
    } catch {
      setError(intl.formatMessage({ id: "hub.key.saveFailed" }));
      return false;
    } finally {
      setLoading(false);
    }
  };
  return { configured, loading, error, save };
}
