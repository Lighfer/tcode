import { useEffect, useRef } from "react";
import { useServices } from "@/hooks/useServices.js";
import { useProviderSettingsView } from "@/hooks/useProviderSettingsView.js";
import { useTCodeStore } from "@/store/StoreProvider.js";
import { buildLoginApiKeyDefaultModelPreferenceFromSelection } from "./LoginApiKeyForm.helpers.js";
import { resolveManagedLoginProvider } from "./loginManagedModel.js";

/** 消费既有受管 View；欢迎页不再下载、复制、探测或回滚 Hub 配置。 */
export function useLoginHubPresets(onSaved: () => void | Promise<void>, automatic = true) {
  const { modelSelectionService, providerSettingsService } = useServices();
  const read = useProviderSettingsView();
  const markSuccess = useTCodeStore((state) => state.markApiKeyLoginSuccess);
  const saved = useRef(onSaved);
  const active = useRef(automatic);
  const completed = useRef(false);
  const mounted = useRef(true);
  saved.current = onSaved;
  active.current = automatic;
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (!automatic || completed.current || read.state.status !== "ready") return;
    const candidate = resolveManagedLoginProvider(read.state.view.providers);
    if (!candidate) return;
    completed.current = true;
    void (async () => {
      try {
        const models = await modelSelectionService.getView();
        const current = await providerSettingsService.getView();
        // 读取期间用户可能开始手动配置，或 Hub 已删除该模型；旧结果不能完成新表单。
        if (
          !mounted.current ||
          !active.current ||
          resolveManagedLoginProvider(current.providers) !== candidate ||
          !models.providers.some((provider) => provider.providerId === candidate)
        ) {
          completed.current = false;
          return;
        }
        markSuccess(buildLoginApiKeyDefaultModelPreferenceFromSelection(models, candidate));
        await saved.current();
      } catch {
        completed.current = false; /* 旁路不可用时保留手动表单，不产生 Hub 故障提示。 */
      }
    })();
  }, [automatic, read.state, modelSelectionService, providerSettingsService, markSuccess]);
  return { phase: "done" as const, reason: null };
}
