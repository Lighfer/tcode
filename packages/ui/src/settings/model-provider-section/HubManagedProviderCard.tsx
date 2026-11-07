import { useState } from "react";
import { LockKeyhole } from "lucide-react";
import type { ModelConnectivityResult } from "@tcode/shared";
import { Button } from "@/components/ui/button.js";
import { Card, CardContent } from "@/components/ui/card.js";
import { Input } from "@/components/ui/input.js";
import { useHubPersonalKey } from "@/hooks/useHubPersonalKey.js";
import { useTCodeIntl } from "@/i18n/IntlProvider.js";
import { resolveHubManagedKeyState, type HubManagedKeyState } from "@/lib/hubManagedKeyState.js";
import {
  getProviderFormApiKey,
  getProviderFormLabel,
  type ProviderSettingsFormProvider,
} from "@/lib/providerSettingsFormTypes.js";

const HUB_KEY_STATE_MESSAGE_ID = {
  personal: "hub.key.personal",
  shared: "hub.key.shared",
  missing: "hub.key.missing",
} as const satisfies Record<HubManagedKeyState, string>;

/** 受管字段只读；输入框仅接受用户新输入的个人密钥，不回显共享密钥。 */
export function HubManagedProviderCard({
  provider,
  onTestModel,
}: {
  provider: ProviderSettingsFormProvider;
  onTestModel: (providerId: string, modelId: string) => Promise<ModelConnectivityResult>;
}) {
  const { intl } = useTCodeIntl();
  const [pending, setPending] = useState<string | null>(null);
  const [feedback, setFeedback] = useState("");
  const [keyDraft, setKeyDraft] = useState("");
  const personalKey = useHubPersonalKey(provider.providerId);
  const keyState = resolveHubManagedKeyState({
    personalKeyConfigured: personalKey.configured,
    effectiveApiKey: getProviderFormApiKey(provider),
  });
  const label = getProviderFormLabel(provider);
  const test = async (modelId: string) => {
    setPending(modelId);
    setFeedback(
      intl.formatMessage(
        { id: "settings.modelProvider.testModel.connectingWithIdentity" },
        { provider: label, model: modelId },
      ),
    );
    try {
      const result = await onTestModel(provider.providerId, modelId);
      setFeedback(
        result.success
          ? intl.formatMessage(
              { id: "settings.modelProvider.testModel.successWithIdentity" },
              { provider: label, model: modelId },
            )
          : intl.formatMessage(
              { id: "settings.modelProvider.testModel.failedWithIdentity" },
              { provider: label, model: modelId, reason: result.error.message },
            ),
      );
    } catch {
      setFeedback(intl.formatMessage({ id: "settings.modelProvider.testModel.failed" }));
    } finally {
      setPending(null);
    }
  };
  return (
    <Card data-testid="hub-managed-provider-card">
      <CardContent className="min-w-0 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="min-w-0 break-words text-ui-lg font-medium">{label}</h3>
          <span className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 text-foreground-subtle">
            <LockKeyhole className="size-4" />
            {intl.formatMessage({ id: "hub.model.readonly" })}
          </span>
        </div>
        <p className="text-foreground-subtle">
          {intl.formatMessage({ id: "hub.model.description" })}
        </p>
        <dl className="min-w-0 space-y-2">
          <div>
            <dt className="text-foreground-subtle">
              {intl.formatMessage({ id: "settings.modelProvider.apiFormat" })}
            </dt>
            <dd className="break-all">{provider.config.api?.type}</dd>
          </div>
          <div>
            <dt className="text-foreground-subtle">
              {intl.formatMessage({ id: "settings.modelProvider.baseUrl" })}
            </dt>
            <dd className="break-all">{provider.config.api?.baseUrl}</dd>
          </div>
          <div>
            <dt className="text-foreground-subtle">
              {intl.formatMessage({ id: "settings.modelProvider.apiKey" })}
            </dt>
            <dd className="space-y-2">
              <p>{intl.formatMessage({ id: HUB_KEY_STATE_MESSAGE_ID[keyState] })}</p>
              <Input
                aria-label={intl.formatMessage({ id: "hub.key.label" })}
                type="password"
                autoComplete="new-password"
                value={keyDraft}
                onChange={(event) => setKeyDraft(event.target.value)}
                placeholder={intl.formatMessage({ id: "hub.key.placeholder" })}
                maxLength={8192}
                disabled={personalKey.loading}
              />
              <div className="flex flex-wrap gap-2">
                <Button
                  disabled={personalKey.loading || !keyDraft.trim()}
                  onClick={() => {
                    void personalKey.save(keyDraft).then((saved) => {
                      if (saved) setKeyDraft("");
                    });
                  }}
                >
                  {intl.formatMessage({ id: "hub.key.save" })}
                </Button>
                <Button
                  variant="outline"
                  disabled={personalKey.loading || !personalKey.configured}
                  onClick={() => {
                    void personalKey.save(null).then((saved) => {
                      if (saved) setKeyDraft("");
                    });
                  }}
                >
                  {intl.formatMessage({ id: "hub.key.reset" })}
                </Button>
              </div>
              {personalKey.error ? (
                <p role="alert" className="text-destructive">
                  {personalKey.error}
                </p>
              ) : null}
            </dd>
          </div>
        </dl>
        <ul className="space-y-2">
          {provider.models.map((model) => (
            <li
              key={model.modelId}
              className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3"
            >
              <div className="min-w-0 space-y-1">
                <span className="break-all">{model.modelId}</span>
                {model.config?.properties?.inputFormat?.supportsImage ? (
                  <p className="text-foreground-subtle" data-testid="hub-model-image-limit">
                    {intl.formatMessage({ id: "settings.modelProvider.maxImages" })}：
                    {model.config.properties.inputFormat.maxImages ??
                      intl.formatMessage({ id: "settings.modelProvider.maxImagesUnlimited" })}
                  </p>
                ) : null}
              </div>
              <Button
                variant="outline"
                disabled={pending !== null || !model.executable}
                onClick={() => void test(model.modelId)}
              >
                {intl.formatMessage({ id: "settings.modelProvider.testModel" })}
              </Button>
            </li>
          ))}
        </ul>
        {feedback ? (
          <p role="status" className="break-words">
            {feedback}
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}
