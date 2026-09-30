import { useCallback, useMemo, useState } from "react";
import { useServices } from "@/hooks/useServices.js";
import { useTCodeIntl } from "@/i18n/IntlProvider.js";
import {
  connectLoginCustomProvider,
  fetchLoginCustomProviderModels,
} from "@/login/loginCustomProvider.js";
import type { LoginProviderVerifyDeps } from "@/login/loginProviderVerify.js";

/** 欢迎页「自定义（OpenAI 兼容）」的输入状态与动作；待定供应商记录由表单统一持有。 */
export function useLoginCustomProvider() {
  const { intl } = useTCodeIntl();
  const { providerSettingsService } = useServices();
  const [baseUrl, setBaseUrlValue] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [modelId, setModelId] = useState("");
  const [fetchedModelIds, setFetchedModelIds] = useState<readonly string[]>([]);
  const [fetching, setFetching] = useState(false);

  const providerName = intl.formatMessage({ id: "login.custom.option" });
  const provisionDeps = useMemo(
    () => ({
      createPersonalProvider: (
        input: Parameters<typeof providerSettingsService.createPersonalProvider>[0],
      ) => providerSettingsService.createPersonalProvider(input),
      deletePersonalProvider: (providerId: string) =>
        providerSettingsService.deletePersonalProvider(providerId),
      addPersonalModel: (
        providerId: string,
        modelId: string,
        config: Readonly<Record<string, never>>,
        useRecommendedConfig: boolean,
      ) =>
        providerSettingsService.addPersonalModel(providerId, modelId, config, useRecommendedConfig),
      listRemoteProviderModels: (providerId: string) =>
        providerSettingsService.listRemoteProviderModels(providerId),
    }),
    [providerSettingsService],
  );

  // 接口地址或 Key 变化后，之前取回的模型列表不再对应当前接口。
  const setBaseUrl = useCallback((value: string) => {
    setBaseUrlValue(value);
    setFetchedModelIds([]);
  }, []);
  const updateApiKey = useCallback((value: string) => {
    setApiKey(value);
    setFetchedModelIds([]);
  }, []);

  const connect = useCallback(
    (previousProviderId: string | null, verifyDeps: LoginProviderVerifyDeps) =>
      connectLoginCustomProvider(
        { providerName, baseUrl, apiKey, modelId, previousProviderId },
        { ...provisionDeps, ...verifyDeps },
      ),
    [apiKey, baseUrl, modelId, providerName, provisionDeps],
  );

  const fetchModels = useCallback(
    async (previousProviderId: string | null) => {
      setFetching(true);
      try {
        const result = await fetchLoginCustomProviderModels(
          { providerName, baseUrl, apiKey, previousProviderId },
          provisionDeps,
        );
        setFetchedModelIds(result.status === "listed" ? result.modelIds : []);
        return result;
      } finally {
        setFetching(false);
      }
    },
    [apiKey, baseUrl, providerName, provisionDeps],
  );

  return {
    baseUrl,
    apiKey,
    modelId,
    fetchedModelIds,
    fetching,
    canSubmit: baseUrl.trim() !== "" && modelId.trim() !== "",
    setBaseUrl,
    setApiKey: updateApiKey,
    setModelId,
    connect,
    fetchModels,
  };
}

export type LoginCustomProviderState = ReturnType<typeof useLoginCustomProvider>;
