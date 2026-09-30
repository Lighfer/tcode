import { TID_LOGIN_API_KEY_INPUT } from "@tcode/shared";
import { Input } from "@/components/ui/input.js";
import { usePlatform } from "@/hooks/usePlatform.js";
import { useTCodeIntl } from "@/i18n/IntlProvider.js";
import { shouldShowLoginApiKeyLink } from "@/login/LoginApiKeyForm.helpers.js";

interface LoginApiKeyFieldProps {
  value: string;
  apiKeyUrl: string | null | undefined;
  disabled: boolean;
  onChange: (value: string) => void;
  onSubmit: () => void;
}

export function LoginApiKeyField({
  value,
  apiKeyUrl,
  disabled,
  onChange,
  onSubmit,
}: LoginApiKeyFieldProps) {
  const { intl } = useTCodeIntl();
  const platform = usePlatform();
  // 用户已经输入或回填 API Key 后，右侧获取入口会挤占密码输入区域。
  const showApiKeyLink = shouldShowLoginApiKeyLink(value, apiKeyUrl ?? undefined);

  return (
    <div className="relative">
      <Input
        id="login-api-key"
        type="password"
        size="lg"
        className={`h-10 w-full text-ui-base ${showApiKeyLink ? "pr-28" : ""}`}
        data-testid={TID_LOGIN_API_KEY_INPUT}
        aria-label={intl.formatMessage({
          id: "login.apiKey.placeholder",
        })}
        value={value}
        placeholder={intl.formatMessage({
          id: "login.apiKey.placeholder",
        })}
        autoComplete="off"
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && value.trim() && !disabled) onSubmit();
        }}
      />
      {showApiKeyLink ? (
        <button
          type="button"
          className="absolute right-3.5 top-1/2 -translate-y-1/2 text-ui-base font-medium text-brand underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50"
          disabled={disabled}
          onClick={() => {
            if (apiKeyUrl) {
              platform.openExternal(apiKeyUrl);
            }
          }}
        >
          {intl.formatMessage({ id: "login.apiKey.getApiKey" })}
        </button>
      ) : null}
    </div>
  );
}
