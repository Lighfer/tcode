import { MenuOutlined } from "../icons.js";
import { Button, Drawer } from "antd";
import { Suspense, useEffect, useState, type ReactNode } from "react";
import { useMediaQuery } from "../../hooks/useMediaQuery.js";
import { usePersistedFlag } from "../../hooks/usePersistedFlag.js";
import type { RouteId } from "../../routes.js";
import { PageLoading } from "../DataState.js";
import { BrandMark } from "./BrandMark.js";
import { pageTitle } from "./navigation.js";
import { SidebarNav } from "./SidebarNav.js";

const COLLAPSED_STORAGE_KEY = "tcode-hub-admin:sidebar-collapsed:v1";
/** 小于该宽度导航收入顶部栏的抽屉。 */
const DRAWER_QUERY = "(max-width: 959px)";
/** 介于抽屉与该宽度之间时强制收起为图标导航，保证内容区宽度。 */
const AUTO_COLLAPSE_QUERY = "(max-width: 1099px)";

interface AppShellProps {
  route: RouteId;
  onNavigate: (route: RouteId) => void;
  onLogout: () => void;
  children: ReactNode;
}

export function AppShell({ route, onNavigate, onLogout, children }: AppShellProps) {
  const useDrawer = useMediaQuery(DRAWER_QUERY);
  const autoCollapsed = useMediaQuery(AUTO_COLLAPSE_QUERY);
  const [userCollapsed, toggleCollapsed] = usePersistedFlag(COLLAPSED_STORAGE_KEY);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const collapsed = !useDrawer && (autoCollapsed || userCollapsed);

  useEffect(() => {
    document.title = `${pageTitle(route)} · TCode Hub`;
  }, [route]);

  const navigate = (next: RouteId) => {
    setDrawerOpen(false);
    onNavigate(next);
  };

  return (
    <div className={`app-shell${collapsed ? " app-shell--collapsed" : ""}`}>
      <a className="skip-link" href="#main-content">
        跳到主要内容
      </a>
      {useDrawer ? (
        <>
          <header className="topbar">
            <Button
              type="text"
              icon={<MenuOutlined />}
              aria-label="打开导航"
              aria-expanded={drawerOpen}
              onClick={() => setDrawerOpen(true)}
            />
            <span className="topbar__brand">
              <BrandMark />
              TCode Hub
            </span>
          </header>
          <Drawer
            placement="left"
            size={260}
            open={drawerOpen}
            onClose={() => setDrawerOpen(false)}
            title={
              <span className="topbar__brand">
                <BrandMark />
                TCode Hub
              </span>
            }
            styles={{ body: { padding: 0 } }}
          >
            <SidebarNav
              route={route}
              collapsed={false}
              showBrand={false}
              onNavigate={navigate}
              onLogout={onLogout}
            />
          </Drawer>
        </>
      ) : (
        <aside className="sidebar" aria-label="侧边栏">
          <SidebarNav
            route={route}
            collapsed={collapsed}
            onNavigate={onNavigate}
            onLogout={onLogout}
            onToggleCollapsed={autoCollapsed ? undefined : toggleCollapsed}
          />
        </aside>
      )}
      <main id="main-content" className="app-shell__content">
        <Suspense fallback={<PageLoading />}>{children}</Suspense>
      </main>
    </div>
  );
}
