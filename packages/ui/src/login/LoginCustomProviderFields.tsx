import { Loader2Icon } from "lucide-react";
import {
  TID_LOGIN_CUSTOM_API_KEY_INPUT,
  TID_LOGIN_CUSTOM_BASE_URL_INPUT,
  TID_LOGIN_CUSTOM_FETCH_MODELS_BUTTON,
  TID_LOGIN_CUSTOM_MODEL_INPUT,
  TID_LOGIN_CUSTOM_MODEL_PICKER_ITEM,
  TID_LOGIN_CUSTOM_MODEL_PICKER_TRIGGER,
  testId,
} from "@tcode/shared";
import { Input } from "@/components/ui/input.js";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select.js";
import { useTCodeIntl } from "@/i18n/IntlProvider.js";
import type { LoginCustomProviderState } from "@/login/useLoginCustomProvider.js";

interface LoginCustomProviderFieldsProps {
  custom: LoginCustomProviderState;
  disabled: boolean;
  onEdited: () => void;
  onFetchModels: () => void;
  onSubmit: () => void;
}

export function LoginCustomProviderFields({
  custom,
  disabled,
  onEdited,
  onFetchModels,
  onSubmit,
}: LoginCustomProviderFieldsProps) {
  const { intl } = useTCodeIntl();
  const fieldClassName = "h-10 w-full text-ui-base";

  const inputHandlers = (apply: (value: string) => void) => ({
    autoComplete: "off",
    spellCheck: false,
    onChange: (event: { target: { value: string } }) => {
      apply(event.target.value);
      onEdited();
    },
    onKeyDown: (event: { key: string }) => {
      if (event.key === "Enter") onSubmit();
    },
  });

  return (
    <div className="space-y-2">
      <Input
        id="login-custom-base-url"
        size="lg"
        inputMode="url"
        className={fieldClassName}
        data-testid={TID_LOGIN_CUSTOM_BASE_URL_INPUT}
        aria-label={intl.formatMessage({ id: "login.custom.baseUrlPlaceholder" })}
        placeholder={intl.formatMessage({ id: "login.custom.baseUrlPlaceholder" })}
        value={custom.baseUrl}
        {...inputHandlers(custom.setBaseUrl)}
      />
      <Input
        id="login-custom-api-key"
        type="password"
        size="lg"
        className={fieldClassName}
        data-testid={TID_LOGIN_CUSTOM_API_KEY_INPUT}
        aria-label={intl.formatMessage({ id: "login.custom.apiKeyPlaceholder" })}
        placeholder={intl.formatMessage({ id: "login.custom.apiKeyPlaceholder" })}
        value={custom.apiKey}
        {...inputHandlers(custom.setApiKey)}
      />
      <Input
        id="login-custom-model"
        size="lg"
        className={fieldClassName}
        data-testid={TID_LOGIN_CUSTOM_MODEL_INPUT}
        aria-label={intl.formatMessage({ id: "login.custom.modelPlaceholder" })}
        placeholder={intl.formatMessage({ id: "login.custom.modelPlaceholder" })}
        value={custom.modelId}
        {...inputHandlers(custom.setModelId)}
      />
      {custom.fetchedModelIds.length > 0 ? (
        <Select
          value={custom.fetchedModelIds.includes(custom.modelId) ? custom.modelId : undefined}
          onValueChange={(value) => {
            custom.setModelId(value);
            onEdited();
          }}
          disabled={disabled}
        >
          <SelectTrigger
            size="lg"
            className={fieldClassName}
            data-testid={TID_LOGIN_CUSTOM_MODEL_PICKER_TRIGGER}
            aria-label={intl.formatMessage({ id: "login.custom.modelPickerPlaceholder" })}
          >
            <SelectValue
              placeholder={intl.formatMessage({ id: "login.custom.modelPickerPlaceholder" })}
            />
          </SelectTrigger>
          <SelectContent align="end" className="rounded-lg">
            {custom.fetchedModelIds.map((fetchedModelId) => (
              <SelectItem
                key={fetchedModelId}
                value={fetchedModelId}
                className="rounded-md"
                data-testid={testId(TID_LOGIN_CUSTOM_MODEL_PICKER_ITEM, fetchedModelId)}
              >
                {fetchedModelId}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : null}
      <div className="flex justify-end">
        <button
          type="button"
          className="inline-flex items-center gap-1.5 text-ui-base font-medium text-brand underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50"
          data-testid={TID_LOGIN_CUSTOM_FETCH_MODELS_BUTTON}
          disabled={disabled || custom.fetching || custom.baseUrl.trim() === ""}
          onClick={onFetchModels}
        >
          {custom.fetching ? <Loader2Icon className="size-3.5 animate-spin" /> : null}
          {intl.formatMessage({
            id: custom.fetching ? "login.custom.fetchingModels" : "login.custom.fetchModels",
          })}
        </button>
      </div>
    </div>
  );
}
