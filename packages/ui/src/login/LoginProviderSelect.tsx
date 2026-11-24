import { resolveProviderTemplateName } from "@tcode/provider";
import { ServerIcon } from "lucide-react";
import {
  TID_LOGIN_API_KEY_PROVIDER_ITEM,
  TID_LOGIN_API_KEY_PROVIDER_TRIGGER,
  testId,
  toZhOrEnLocale,
} from "@tcode/shared";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select.js";
import { useTCodeIntl } from "@/i18n/IntlProvider.js";
import { ProviderLogo } from "@/settings/model-provider-section/ProviderLogo.js";
import {
  LOGIN_CUSTOM_TEMPLATE_VALUE,
  type LoginApiKeyTemplate,
} from "@/login/LoginApiKeyForm.helpers.js";

interface LoginProviderSelectProps {
  templates: readonly LoginApiKeyTemplate[];
  value: string | undefined;
  disabled: boolean;
  onChange: (value: string) => void;
}

export function LoginProviderSelect({
  templates,
  value,
  disabled,
  onChange,
}: LoginProviderSelectProps) {
  const { intl, locale } = useTCodeIntl();
  return (
    <div>
      <Select value={value} onValueChange={onChange} disabled={disabled}>
        <SelectTrigger
          id="login-api-key-provider"
          size="lg"
          className="h-10 w-full text-ui-base"
          data-testid={TID_LOGIN_API_KEY_PROVIDER_TRIGGER}
          aria-label={intl.formatMessage({
            id: "login.apiKey.providerLabel",
          })}
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent align="end" className="rounded-lg">
          {templates.map((template) => (
            <SelectItem
              key={template.templateId}
              value={template.templateId}
              className="rounded-md"
              data-testid={testId(TID_LOGIN_API_KEY_PROVIDER_ITEM, template.templateId)}
            >
              <ProviderLogo logo={template.config.logo} className="size-4" />
              {resolveProviderTemplateName(template.templateId, template, toZhOrEnLocale(locale))}
            </SelectItem>
          ))}
          <SelectItem
            value={LOGIN_CUSTOM_TEMPLATE_VALUE}
            className="rounded-md"
            data-testid={testId(TID_LOGIN_API_KEY_PROVIDER_ITEM, LOGIN_CUSTOM_TEMPLATE_VALUE)}
          >
            <ServerIcon className="size-4" />
            {intl.formatMessage({ id: "login.custom.option" })}
          </SelectItem>
        </SelectContent>
      </Select>
    </div>
  );
}
