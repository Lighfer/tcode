import { useEffect, useState } from "react";
import { api } from "./api/endpoints.js";
import { setUnauthorizedListener } from "./api/client.js";
import { Shell } from "./components/Shell.js";
import { useRoute } from "./hooks/useRoute.js";
import { useTheme } from "./hooks/useTheme.js";
import { useI18n } from "./i18n/index.js";
import { CatalogPage } from "./pages/CatalogPage.js";
import { ConfigPage } from "./pages/ConfigPage.js";
import { LoginPage } from "./pages/LoginPage.js";
import { OverviewPage } from "./pages/OverviewPage.js";
import { PluginsPage } from "./pages/PluginsPage.js";
import { PresetsPage } from "./pages/PresetsPage.js";
import { ScenesPage } from "./pages/ScenesPage.js";
import { SharesPage } from "./pages/SharesPage.js";
import { UpdateFilesPage } from "./pages/UpdateFilesPage.js";
import type { RouteId } from "./routes.js";

type SessionState = "checking" | "anonymous" | "authenticated";

function renderPage(route: RouteId, navigate: (route: RouteId) => void) {
  switch (route) {
    case "overview":
      return <OverviewPage onNavigate={navigate} />;
    case "config":
      return <ConfigPage />;
    case "scenes":
      return <ScenesPage />;
    case "presets":
      return <PresetsPage />;
    case "plugins":
      return <PluginsPage />;
    case "catalog":
      return <CatalogPage />;
    case "shares":
      return <SharesPage />;
    case "updates":
      return <UpdateFilesPage />;
  }
}

export function App() {
  const { t } = useI18n();
  const theme = useTheme();
  const { route, navigate } = useRoute();
  const [session, setSession] = useState<SessionState>("checking");

  useEffect(() => {
    setUnauthorizedListener(() => setSession("anonymous"));
    api.session().then(
      () => setSession("authenticated"),
      () => setSession("anonymous"),
    );
    return () => setUnauthorizedListener(null);
  }, []);

  const logout = async () => {
    await api.logout().catch(() => undefined);
    setSession("anonymous");
  };

  if (session === "checking") {
    return (
      <div className="login">
        <p className="muted">{t("login.checking")}</p>
      </div>
    );
  }
  if (session === "anonymous") {
    return (
      <LoginPage
        onLoggedIn={() => setSession("authenticated")}
        themeMode={theme.mode}
        onThemeChange={theme.setMode}
      />
    );
  }
  return (
    <Shell
      route={route}
      onNavigate={navigate}
      themeMode={theme.mode}
      onThemeChange={theme.setMode}
      onLogout={logout}
    >
      {renderPage(route, navigate)}
    </Shell>
  );
}
