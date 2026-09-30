import { useState } from "react";
import type { FormEvent } from "react";
import { describeError } from "../api/describeError.js";
import { ApiError } from "../api/client.js";
import { api } from "../api/endpoints.js";
import { LocaleToggle, ThemeToggle } from "../components/Preferences.js";
import { Field, Notice } from "../components/ui.js";
import { useI18n } from "../i18n/index.js";
import type { Translate } from "../i18n/translate.js";
import { isPlaintextRemoteOrigin } from "../lib/origin.js";
import type { ThemeMode } from "../theme.js";

const DEFAULT_THROTTLE_SECONDS = 60;

function loginFailureMessage(error: unknown, t: Translate): string {
  if (error instanceof ApiError && error.status === 401) return t("login.invalid");
  if (error instanceof ApiError && error.status === 429) {
    return t("login.throttled", { seconds: error.retryAfterSeconds ?? DEFAULT_THROTTLE_SECONDS });
  }
  return describeError(error, t);
}

interface LoginPageProps {
  onLoggedIn: () => void;
  themeMode: ThemeMode;
  onThemeChange: (mode: ThemeMode) => void;
}

export function LoginPage({ onLoggedIn, themeMode, onThemeChange }: LoginPageProps) {
  const { t } = useI18n();
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      await api.login(token);
      onLoggedIn();
    } catch (error) {
      setMessage(loginFailureMessage(error, t));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login">
      <form className="login__card" onSubmit={submit}>
        <div className="login__head">
          <img className="brand__mark" src="/admin/favicon.svg" alt="" />
          <div>
            <h1 className="frame__title">{t("login.title")}</h1>
            <p className="frame__subtitle">{t("app.name")}</p>
          </div>
        </div>
        <p className="muted">{t("login.subtitle")}</p>
        <Field label={t("login.token")}>
          {(id) => (
            <input
              id={id}
              className="input mono"
              type="password"
              autoComplete="current-password"
              autoFocus
              value={token}
              onChange={(event) => setToken(event.target.value)}
            />
          )}
        </Field>
        {message ? (
          <Notice tone="danger">
            <span role="alert">{message}</span>
          </Notice>
        ) : null}
        {isPlaintextRemoteOrigin(window.location) ? (
          <Notice tone="warning">{t("login.insecure")}</Notice>
        ) : null}
        <button type="submit" className="btn btn--primary" disabled={busy || token.length === 0}>
          {t("login.submit")}
        </button>
        <div className="login__preferences">
          <ThemeToggle mode={themeMode} onChange={onThemeChange} />
          <LocaleToggle />
        </div>
      </form>
    </div>
  );
}
