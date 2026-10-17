import { useCallback, useEffect, useState } from "react";
import { api } from "./api/endpoints.js";
import { setUnauthorizedListener } from "./api/client.js";
import { Shell } from "./components/Shell.js";
import { useRoute } from "./hooks/useRoute.js";
import { useTheme } from "./hooks/useTheme.js";
import { useI18n } from "./i18n/index.js";
import { SkillsPage } from "./pages/SkillsPage.js";
import { ConfigPage } from "./pages/ConfigPage.js";
import { LoginPage } from "./pages/LoginPage.js";
import { OverviewPage } from "./pages/OverviewPage.js";
import { PluginsPage } from "./pages/PluginsPage.js";
import { PresetsPage } from "./pages/PresetsPage.js";
import { ScenesPage } from "./pages/ScenesPage.js";
import { SharesPage } from "./pages/SharesPage.js";
import { UpdateFilesPage } from "./pages/UpdateFilesPage.js";
import { TerminalsPage } from "./pages/TerminalsPage.js";
import { MessagesPage } from "./pages/MessagesPage.js";
import type { RouteId } from "./routes.js";
import { IpUsersProvider } from "./components/TerminalIp.js";
import { UsagePage } from "./pages/UsagePage.js";

type SessionState = "checking" | "anonymous" | "authenticated";

function renderPage(
  route: RouteId,
  navigate: (route: RouteId) => void,
  messageSeed: readonly string[],
  onMessageSelected: (ids: string[]) => void,
  onSelectionConsumed: () => void,
) {
  switch (route) {
    case "usage":
      return <UsagePage />;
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
    case "skills":
      return <SkillsPage />;
    case "shares":
      return <SharesPage />;
    case "updates":
      return <UpdateFilesPage />;
    case "terminals":
      return <TerminalsPage onMessageSelected={onMessageSelected} />;
    case "messages":
      return (
        <MessagesPage initialSelectedIds={messageSeed} onSelectionConsumed={onSelectionConsumed} />
      );
  }
}

export function App() {
  const { t } = useI18n();
  useTheme();
  const { route, navigate } = useRoute();
  const [session, setSession] = useState<SessionState>("checking");
  const [messageSeed, setMessageSeed] = useState<readonly string[]>([]);
  const clearMessageSeed = useCallback(() => setMessageSeed([]), []);
  const sendToSelection = (ids: string[]) => {
    setMessageSeed([...ids]);
    navigate("messages");
  };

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
    return <LoginPage onLoggedIn={() => setSession("authenticated")} />;
  }
  return (
    <IpUsersProvider route={route}>
      <Shell route={route} onNavigate={navigate} onLogout={logout}>
        {renderPage(route, navigate, messageSeed, sendToSelection, clearMessageSeed)}
      </Shell>
    </IpUsersProvider>
  );
}
