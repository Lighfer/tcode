import { useMemo, useState } from "react";
import { isApiKeyAccess, resolveProviderTemplateName } from "@tcode/provider";
import { Loader2Icon, TriangleAlertIcon } from "lucide-react";
import {
  TID_LOGIN_API_KEY_CONTINUE_BUTTON,
  TID_LOGIN_API_KEY_ERROR,
  TID_LOGIN_API_KEY_SKIP_BUTTON,
  toZhOrEnLocale,
} from "@tcode/shared";
import { Alert, AlertDescription } from "@/components/ui/alert.js";
import { Button } from "@/components/ui/button.js";
import { useProviderSettingsView } from "@/hooks/useProviderSettingsView.js";
import { useServices } from "@/hooks/useServices.js";
import { useTCodeIntl } from "@/i18n/IntlProvider.js";
import { logger } from "@/logger.js";
import {
  LOGIN_CUSTOM_TEMPLATE_VALUE,
  buildLoginApiKeyDefaultModelPreferenceFromSelection,
  buildLoginApiKeySkipSettings,
  listLoginApiKeyTemplates,
  resolveLoginApiKeyDefaultTemplateId,
  resolveLoginApiKeyProbeModelId,
} from "@/login/LoginApiKeyForm.helpers.js";
import { LoginApiKeyField } from "@/login/LoginApiKeyField.js";
import { LoginCustomProviderFields } from "@/login/LoginCustomProviderFields.js";
import { LoginProviderSelect } from "@/login/LoginProviderSelect.js";
import { connectLoginApiKeyProvider } from "@/login/loginApiKeyContinue.js";
import type {
  LoginProviderVerifyDeps,
  LoginProviderVerifyResult,
} from "@/login/loginProviderVerify.js";
import { useLoginCustomProvider } from "@/login/useLoginCustomProvider.js";
import { useLoginHubPresets } from "@/login/useLoginHubPresets.js";
import { useTCodeStore } from "@/store/StoreProvider.js";

interface LoginApiKeyFormProps {
  onSaved: () => void | Promise<void>;
  onSkipped: () => void | Promise<void>;
}

const PROBE_ERROR_MESSAGE_ID = {
  auth: "login.apiKey.error.auth",
  endpoint: "login.apiKey.error.endpoint",
  model: "login.apiKey.error.model",
} as const;

const CUSTOM_INVALID_MESSAGE_ID = {
  "empty-base-url": "login.custom.error.emptyBaseUrl",
  "invalid-base-url": "login.custom.error.invalidBaseUrl",
  "empty-model": "login.custom.error.emptyModel",
} as const;

export function LoginApiKeyForm({ onSaved, onSkipped }: LoginApiKeyFormProps) {
  const { intl, locale } = useTCodeIntl();
  const { fileService, modelSelectionService, providerSettingsService, settingService } =
    useServices();
  const markApiKeyLoginSuccess = useTCodeStore((state) => state.markApiKeyLoginSuccess);
  const [templateId, setTemplateId] = useState<string | null>(null);
  const [apiKeyValue, setApiKeyValue] = useState("");
  const [pendingProviderId, setPendingProviderId] = useState<string | null>(null);
  const [phase, setPhase] = useState<"save" | "probe" | null>(null);
  const [skipping, setSkipping] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const custom = useLoginCustomProvider();
  const [automaticHubLogin, setAutomaticHubLogin] = useState(true);
  useLoginHubPresets(onSaved, automaticHubLogin);
  const providerSettingsRead = useProviderSettingsView();
  const providerSettingsView =
    providerSettingsRead.state.status === "ready" ? providerSettingsRead.state.view : null;
  const templates = useMemo(
    () => listLoginApiKeyTemplates(providerSettingsView?.providerTemplates),
    [providerSettingsView?.providerTemplates],
  );
  const isCustom = templateId === LOGIN_CUSTOM_TEMPLATE_VALUE;
  const selectedTemplateId = templates.some((template) => template.templateId === templateId)
    ? templateId
    : resolveLoginApiKeyDefaultTemplateId(templates);
  const selectedTemplate = templates.find((template) => template.templateId === selectedTemplateId);
  const providerLabel = selectedTemplate
    ? resolveProviderTemplateName(
        selectedTemplate.templateId,
        selectedTemplate,
        toZhOrEnLocale(locale),
      )
    : intl.formatMessage({ id: "login.apiKey.providerLabel" });
  const templateAccess = selectedTemplate?.config.access;
  const apiKeyUrl = isApiKeyAccess(templateAccess) ? templateAccess.apiKeyManagementUrl : undefined;
  const busy = phase !== null || skipping || custom.fetching;

  const verifyDeps = (): LoginProviderVerifyDeps => ({
    readModelId: async (providerId) =>
      resolveLoginApiKeyProbeModelId(await modelSelectionService.getView(), providerId),
    ensureConversationWorkspace: () => fileService.ensureConversationWorkspace(),
    testModelConnectivity: async (input) => {
      setPhase("probe");
      return providerSettingsService.testModelConnectivity(input);
    },
  });

  const finishConnect = async (result: LoginProviderVerifyResult) => {
    setPendingProviderId(result.providerId);
    if (result.status === "failed") {
      logger.warn("[LoginEntry] 供应商连通性探测未通过", {
        templateId: isCustom ? LOGIN_CUSTOM_TEMPLATE_VALUE : selectedTemplateId,
        kind: result.kind,
      });
      setError(
        result.kind === "other"
          ? intl.formatMessage(
              { id: "login.apiKey.error.other" },
              {
                reason: result.detail || intl.formatMessage({ id: "login.apiKey.error.unknown" }),
              },
            )
          : intl.formatMessage({ id: PROBE_ERROR_MESSAGE_ID[result.kind] }),
      );
      return;
    }
    const defaultModelPreference = buildLoginApiKeyDefaultModelPreferenceFromSelection(
      await modelSelectionService.getView(),
      result.providerId,
    );
    markApiKeyLoginSuccess(defaultModelPreference);
    await onSaved();
  };

  const reportSaveError = (saveError: unknown) => {
    logger.error("[LoginEntry] 保存 API Key provider 失败", {
      templateId: isCustom ? LOGIN_CUSTOM_TEMPLATE_VALUE : selectedTemplateId,
      error: saveError,
    });
    setError(
      intl.formatMessage(
        { id: "login.apiKey.saveError" },
        {
          error: saveError instanceof Error ? saveError.message : String(saveError),
        },
      ),
    );
  };

  const saveApiKeyProvider = async () => {
    setPhase("save");
    setError(null);
    try {
      const result = await connectLoginApiKeyProvider(
        {
          apiKey: apiKeyValue,
          templateId: selectedTemplateId,
          previousProviderId: pendingProviderId,
        },
        {
          listTemplates: async () => (await providerSettingsService.getView()).providerTemplates,
          createPersonalProvider: (input) => providerSettingsService.createPersonalProvider(input),
          deletePersonalProvider: (providerId) =>
            providerSettingsService.deletePersonalProvider(providerId),
          ...verifyDeps(),
        },
      );
      if (result.status === "invalid") {
        setError(
          intl.formatMessage(
            {
              id:
                result.reason === "empty-key"
                  ? "login.apiKey.emptyError"
                  : "login.apiKey.providerMissingError",
            },
            { provider: providerLabel },
          ),
        );
        return;
      }
      await finishConnect(result);
    } catch (saveError) {
      reportSaveError(saveError);
    } finally {
      setPhase(null);
    }
  };

  const saveCustomProvider = async () => {
    setPhase("save");
    setError(null);
    try {
      const result = await custom.connect(pendingProviderId, verifyDeps());
      if (result.status === "invalid") {
        setError(intl.formatMessage({ id: CUSTOM_INVALID_MESSAGE_ID[result.reason] }));
        return;
      }
      await finishConnect(result);
    } catch (saveError) {
      reportSaveError(saveError);
    } finally {
      setPhase(null);
    }
  };

  const fetchCustomModels = async () => {
    setError(null);
    try {
      const result = await custom.fetchModels(pendingProviderId);
      if (result.status === "invalid") {
        setError(intl.formatMessage({ id: CUSTOM_INVALID_MESSAGE_ID[result.reason] }));
        return;
      }
      setPendingProviderId(result.providerId);
      if (result.status === "failed") {
        logger.warn("[LoginEntry] 获取自定义供应商模型列表失败", { detail: result.detail });
        setError(
          intl.formatMessage(
            { id: "login.custom.fetchError" },
            {
              reason: result.detail || intl.formatMessage({ id: "login.apiKey.error.unknown" }),
            },
          ),
        );
      } else if (result.modelIds.length === 0) {
        setError(intl.formatMessage({ id: "login.custom.fetchEmpty" }));
      }
    } catch (fetchError) {
      reportSaveError(fetchError);
    }
  };

  const skipApiKeyProvider = async () => {
    setSkipping(true);
    setError(null);
    try {
      // 跳过只表示用户确认先不配供应商，不能写入空 API Key
      // 或触发 API Key 登录成功事件，否则后续模型选择会误以为已有可用凭据。
      await settingService.update(buildLoginApiKeySkipSettings(Date.now()));
      await onSkipped();
    } catch (skipError) {
      logger.error("[LoginEntry] 跳过 API Key 登录失败", {
        templateId: selectedTemplateId,
        error: skipError,
      });
      setError(
        intl.formatMessage(
          { id: "login.apiKey.skipError" },
          {
            error: skipError instanceof Error ? skipError.message : String(skipError),
          },
        ),
      );
    } finally {
      setSkipping(false);
    }
  };

  const canContinue = isCustom
    ? custom.canSubmit
    : Boolean(apiKeyValue.trim()) && Boolean(selectedTemplateId);

  return (
    <div
      className="space-y-4"
      onInputCapture={() => setAutomaticHubLogin(false)}
      onPointerDownCapture={() => setAutomaticHubLogin(false)}
      onKeyDownCapture={() => setAutomaticHubLogin(false)}
    >
      <div className="space-y-2">
        <h2 className="text-ui-base font-medium text-foreground">
          {intl.formatMessage({ id: "login.apiKey.title" })}
        </h2>
        <div className="space-y-2">
          <LoginProviderSelect
            templates={templates}
            value={(isCustom ? LOGIN_CUSTOM_TEMPLATE_VALUE : selectedTemplateId) ?? undefined}
            disabled={busy}
            onChange={(value) => {
              setTemplateId(value);
              setError(null);
            }}
          />
          {isCustom ? (
            <LoginCustomProviderFields
              custom={custom}
              disabled={busy}
              onEdited={() => setError(null)}
              onFetchModels={() => void fetchCustomModels()}
              onSubmit={() => {
                if (custom.canSubmit && !busy) void saveCustomProvider();
              }}
            />
          ) : (
            <LoginApiKeyField
              value={apiKeyValue}
              apiKeyUrl={apiKeyUrl}
              disabled={busy}
              onChange={(value) => {
                setApiKeyValue(value);
                setError(null);
              }}
              onSubmit={() => void saveApiKeyProvider()}
            />
          )}
        </div>
      </div>

      {error ? (
        <Alert variant="destructive" data-testid={TID_LOGIN_API_KEY_ERROR}>
          <TriangleAlertIcon className="size-4" />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      <div className="space-y-2">
        <Button
          type="button"
          className="h-10 w-full text-ui-base"
          size="lg"
          data-testid={TID_LOGIN_API_KEY_CONTINUE_BUTTON}
          disabled={!canContinue || busy}
          onClick={() => void (isCustom ? saveCustomProvider() : saveApiKeyProvider())}
        >
          {phase ? <Loader2Icon className="size-4 animate-spin" /> : null}
          {intl.formatMessage({
            id: phase === "probe" ? "login.apiKey.testing" : "login.apiKey.continue",
          })}
        </Button>
        <Button
          type="button"
          variant="link"
          className="h-7 w-full text-ui-base text-foreground-subtle hover:text-foreground"
          data-testid={TID_LOGIN_API_KEY_SKIP_BUTTON}
          disabled={busy}
          onClick={() => void skipApiKeyProvider()}
        >
          {skipping ? <Loader2Icon className="size-4 animate-spin" /> : null}
          {intl.formatMessage({ id: "login.skip" })}
        </Button>
      </div>
    </div>
  );
}
