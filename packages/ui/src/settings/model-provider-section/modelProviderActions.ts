import type { ConfirmDialogRequest } from "@/store/confirmDialogStore.js";
import type { ProviderSettingsFormProvider } from "@/lib/providerSettingsFormTypes.js";
import { getProviderFormLabel } from "@/lib/providerSettingsFormTypes.js";
import type { IntlInstance } from "@/i18n/IntlProvider.js";
import { logger } from "@/logger.js";

export async function confirmAndDeleteModelProvider({
  provider,
  confirmDialog,
  intl,
  deleteProvider,
}: {
  provider: ProviderSettingsFormProvider;
  confirmDialog: (payload: ConfirmDialogRequest) => Promise<boolean>;
  intl: IntlInstance;
  deleteProvider: (providerId: string) => Promise<void>;
}) {
  logger.info("[ModelProviderSection] 请求删除自定义模型供应商", {
    providerId: provider.providerId,
    providerName: getProviderFormLabel(provider),
  });

  const confirmed = await confirmDialog({
    title: intl.formatMessage(
      { id: "settings.modelProvider.deleteConfirmTitle" },
      { name: getProviderFormLabel(provider) },
    ),
    description: intl.formatMessage({
      id: "settings.modelProvider.deleteConfirmDescription",
    }),
    confirmLabel: intl.formatMessage({
      id: "settings.modelProvider.deleteConfirmAction",
    }),
    cancelLabel: intl.formatMessage({ id: "common.cancel" }),
  });
  if (!confirmed) {
    logger.info("[ModelProviderSection] 用户取消删除自定义模型供应商", {
      providerId: provider.providerId,
      providerName: getProviderFormLabel(provider),
    });
    return;
  }

  try {
    await deleteProvider(provider.providerId);
  } catch (error) {
    logger.error("[ModelProviderSection] 删除模型供应商失败", error);
  }
}

export type ModelProviderRefreshResult = "refreshed" | "failed";

/**
 * 重新读取本机的模型供应商列表，并把结果通知界面。
 * 这个按钮只读取本地列表，不向 Hub 发请求（Hub 的模型配置靠控制通道自动推送），
 * 读取很快，没有结果提示时用户无法判断点击是否生效；失败时记录日志并通知，不静默吞掉。
 */
export async function refreshModelProviderSection({
  refresh,
  notify,
}: {
  refresh: () => Promise<void>;
  notify: (result: ModelProviderRefreshResult) => void;
}) {
  try {
    await refresh();
    notify("refreshed");
  } catch (error) {
    logger.warn("[ModelProviderSection] 刷新模型供应商列表失败", error);
    notify("failed");
  }
}
