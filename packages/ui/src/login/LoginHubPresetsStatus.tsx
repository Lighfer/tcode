import { Loader2Icon, TriangleAlertIcon } from "lucide-react";
import { TID_LOGIN_HUB_PRESETS_NOTICE, TID_LOGIN_HUB_PRESETS_PROGRESS } from "@tcode/shared";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert.js";
import { useTCodeIntl } from "@/i18n/IntlProvider.js";
import type { LoginHubPresetsReason } from "@/login/loginHubPresets.js";

export function LoginHubPresetsProgress({ phase }: { phase: "checking" | "provisioning" }) {
  const { intl } = useTCodeIntl();
  return (
    <div
      role="status"
      data-testid={TID_LOGIN_HUB_PRESETS_PROGRESS}
      className="flex items-center justify-center gap-2 py-6 text-ui-base text-foreground-subtle"
    >
      <Loader2Icon className="size-4 animate-spin" />
      {intl.formatMessage({
        id: phase === "checking" ? "login.hubPresets.checking" : "login.hubPresets.provisioning",
      })}
    </div>
  );
}

export function LoginHubPresetsNotice({ reason }: { reason: LoginHubPresetsReason }) {
  const { intl } = useTCodeIntl();
  return (
    <Alert variant="warning" data-testid={TID_LOGIN_HUB_PRESETS_NOTICE}>
      <TriangleAlertIcon className="size-4" />
      <AlertTitle>{intl.formatMessage({ id: "login.hubPresets.fallback" })}</AlertTitle>
      <AlertDescription>{intl.formatMessage({ id: reason.id }, reason.values)}</AlertDescription>
    </Alert>
  );
}
