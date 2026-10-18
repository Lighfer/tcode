import { lazy, useCallback, useEffect, useState } from "react";
import { setUnauthorizedListener } from "./api/client.js";
import { api } from "./api/endpoints.js";
import { PageLoading } from "./components/DataState.js";
import { AppShell } from "./components/shell/AppShell.js";
import { useRoute } from "./hooks/useRoute.js";
import { LoginPage } from "./pages/LoginPage.js";
import type { RouteId } from "./routes.js";

// 每个页面独立分块，进入路由时才加载；使用统计页还会按需加载图表库。
const OverviewPage = lazy(() =>
  import("./pages/overview/OverviewPage.js").then((m) => ({ default: m.OverviewPage })),
);
const PresetsPage = lazy(() =>
  import("./pages/presets/PresetsPage.js").then((m) => ({ default: m.PresetsPage })),
);
const ConfigPage = lazy(() =>
  import("./pages/config/ConfigPage.js").then((m) => ({ default: m.ConfigPage })),
);
const ScenesPage = lazy(() =>
  import("./pages/scenes/ScenesPage.js").then((m) => ({ default: m.ScenesPage })),
);
const SkillsPage = lazy(() =>
  import("./pages/skills/SkillsPage.js").then((m) => ({ default: m.SkillsPage })),
);
const PluginsPage = lazy(() =>
  import("./pages/plugins/PluginsPage.js").then((m) => ({ default: m.PluginsPage })),
);
const UpdateFilesPage = lazy(() =>
  import("./pages/updates/UpdateFilesPage.js").then((m) => ({ default: m.UpdateFilesPage })),
);
const SharesPage = lazy(() =>
  import("./pages/shares/SharesPage.js").then((m) => ({ default: m.SharesPage })),
);
const TerminalsPage = lazy(() =>
  import("./pages/terminals/TerminalsPage.js").then((m) => ({ default: m.TerminalsPage })),
);
const MessagesPage = lazy(() =>
  import("./pages/messages/MessagesPage.js").then((m) => ({ default: m.MessagesPage })),
);
const UsagePage = lazy(() =>
  import("./pages/usage/UsagePage.js").then((m) => ({ default: m.UsagePage })),
);

type SessionState = "checking" | "anonymous" | "authenticated";

export function App() {
  const { route, navigate } = useRoute();
  const [session, setSession] = useState<SessionState>("checking");
  // null 表示没有待处理的发送请求；非 null（含空数组）表示从终端页点击了发送，消息页据此打开新建抽屉。
  const [composeSeed, setComposeSeed] = useState<readonly string[] | null>(null);
  const consumeComposeSeed = useCallback(() => setComposeSeed(null), []);
  const sendToSelection = (ids: string[]) => {
    setComposeSeed([...ids]);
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
        <PageLoading text="正在检查登录状态…" />
      </div>
    );
  }
  if (session === "anonymous") {
    return <LoginPage onLoggedIn={() => setSession("authenticated")} />;
  }
  return (
    <AppShell route={route} onNavigate={navigate} onLogout={logout}>
      {renderPage(route, navigate, composeSeed, sendToSelection, consumeComposeSeed)}
    </AppShell>
  );
}

function renderPage(
  route: RouteId,
  navigate: (route: RouteId) => void,
  composeSeed: readonly string[] | null,
  onMessageSelected: (ids: string[]) => void,
  onSeedConsumed: () => void,
) {
  switch (route) {
    case "overview":
      return <OverviewPage onNavigate={navigate} />;
    case "presets":
      return <PresetsPage />;
    case "config":
      return <ConfigPage />;
    case "scenes":
      return <ScenesPage />;
    case "skills":
      return <SkillsPage />;
    case "plugins":
      return <PluginsPage />;
    case "updates":
      return <UpdateFilesPage />;
    case "shares":
      return <SharesPage />;
    case "terminals":
      return <TerminalsPage onMessageSelected={onMessageSelected} />;
    case "messages":
      return <MessagesPage composeSeed={composeSeed} onSeedConsumed={onSeedConsumed} />;
    case "usage":
      return <UsagePage />;
  }
}
