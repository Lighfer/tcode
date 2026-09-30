import { useEffect, useRef, useState } from "react";
import { useServices } from "@/hooks/useServices.js";
import { isLeftoverOfficialAccountProvider } from "@/lib/leftoverOfficialAccountProvider.js";
import { logger } from "@/logger.js";
import {
  buildLoginApiKeyDefaultModelPreferenceFromSelection,
  resolveLoginApiKeyProbeModelId,
} from "@/login/LoginApiKeyForm.helpers.js";
import {
  describeLoginHubPresetsOutcome,
  runLoginHubPresets,
  type LoginHubPresetsReason,
} from "@/login/loginHubPresets.js";
import { useTCodeStore } from "@/store/StoreProvider.js";

type LoginHubPresetsPhase = "checking" | "provisioning" | "done";

/**
 * 欢迎页挂载后自动读取 Hub 的推荐模型配置并应用，每次挂载只运行一次。
 * 应用成功直接完成登录；其余情况恢复手动表单，并在 reason 中说明没有使用推荐配置的原因。
 */
export function useLoginHubPresets(onSaved: () => void | Promise<void>) {
  const { fileService, modelSelectionService, providerSettingsService } = useServices();
  const markApiKeyLoginSuccess = useTCodeStore((state) => state.markApiKeyLoginSuccess);
  const [phase, setPhase] = useState<LoginHubPresetsPhase>("checking");
  const [reason, setReason] = useState<LoginHubPresetsReason | null>(null);
  const startedRef = useRef(false);
  const onSavedRef = useRef(onSaved);

  useEffect(() => {
    onSavedRef.current = onSaved;
  }, [onSaved]);

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;

    const complete = async (providerId: string) => {
      markApiKeyLoginSuccess(
        buildLoginApiKeyDefaultModelPreferenceFromSelection(
          await modelSelectionService.getView(),
          providerId,
        ),
      );
      await onSavedRef.current();
    };

    void (async () => {
      try {
        const result = await runLoginHubPresets({
          countProviders: async () =>
            (await providerSettingsService.getView()).providers.filter(
              (provider) =>
                !isLeftoverOfficialAccountProvider({
                  providerId: provider.providerId,
                  accessType: provider.effectiveConfig.access?.type,
                }),
            ).length,
          fetchPresets: async () => {
            const fetched = await providerSettingsService.fetchHubProviderPresets();
            if (fetched.status === "ready") setPhase("provisioning");
            return fetched;
          },
          createPersonalProvider: (input) => providerSettingsService.createPersonalProvider(input),
          deletePersonalProvider: (providerId) =>
            providerSettingsService.deletePersonalProvider(providerId),
          addPersonalModel: (providerId, modelId, config, useRecommendedConfig) =>
            providerSettingsService.addPersonalModel(
              providerId,
              modelId,
              config,
              useRecommendedConfig,
            ),
          readModelId: async (providerId) =>
            resolveLoginApiKeyProbeModelId(await modelSelectionService.getView(), providerId),
          ensureConversationWorkspace: () => fileService.ensureConversationWorkspace(),
          testModelConnectivity: (input) => providerSettingsService.testModelConnectivity(input),
          reportRollbackFailure: (providerId, error) =>
            logger.warn("[LoginEntry] 回滚 Hub 推荐配置创建的供应商失败", { providerId, error }),
        });
        if (result.status === "saved") {
          try {
            await complete(result.providerId);
          } catch (error) {
            logger.error("[LoginEntry] Hub 推荐模型配置已保存，但完成登录失败", { error });
          }
          return;
        }
        if (result.status !== "skipped") {
          logger.warn("[LoginEntry] 未使用 Hub 推荐模型配置", { status: result.status });
        }
        setReason(describeLoginHubPresetsOutcome(result));
      } catch (error) {
        // 自动配置只是便利路径，未预期的异常也回到手动表单，不打断首次配置。
        logger.warn("[LoginEntry] Hub 推荐模型配置流程异常，回到手动配置", { error });
      } finally {
        setPhase("done");
      }
    })();
  }, [fileService, markApiKeyLoginSuccess, modelSelectionService, providerSettingsService]);

  return { phase, reason };
}
