import {
  BrainCircuit,
  Boxes,
  HardDriveUpload,
  LayoutDashboard,
  LayoutTemplate,
  LogOut,
  Puzzle,
  Share2,
  SlidersHorizontal,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useI18n } from "../i18n/index.js";
import type { MessageKey } from "../i18n/zh.js";
import { routeToPath, ROUTE_IDS, type RouteId } from "../routes.js";
import type { ThemeMode } from "../theme.js";
import { LocaleToggle, ThemeToggle } from "./Preferences.js";

const NAV_ICONS: Readonly<Record<RouteId, LucideIcon>> = {
  overview: LayoutDashboard,
  config: SlidersHorizontal,
  scenes: LayoutTemplate,
  presets: BrainCircuit,
  plugins: Puzzle,
  catalog: Boxes,
  shares: Share2,
  updates: HardDriveUpload,
};

interface ShellProps {
  route: RouteId;
  onNavigate: (route: RouteId) => void;
  themeMode: ThemeMode;
  onThemeChange: (mode: ThemeMode) => void;
  onLogout: () => void;
  children: ReactNode;
}

export function Shell({
  route,
  onNavigate,
  themeMode,
  onThemeChange,
  onLogout,
  children,
}: ShellProps) {
  const { t } = useI18n();

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <img className="brand__mark" src="/admin/favicon.svg" alt="" />
          <div>
            <div className="brand__title">{t("app.name")}</div>
            <div className="brand__subtitle">{t("app.subtitle")}</div>
          </div>
        </div>
        <nav className="nav" aria-label={t("app.subtitle")}>
          {ROUTE_IDS.map((id) => {
            const Icon = NAV_ICONS[id];
            const label = t(`nav.${id}` satisfies MessageKey);
            return (
              <a
                key={id}
                className="nav__item"
                href={routeToPath(id)}
                aria-label={label}
                title={label}
                aria-current={id === route ? "page" : undefined}
                onClick={(event) => {
                  if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0)
                    return;
                  event.preventDefault();
                  onNavigate(id);
                }}
              >
                <Icon size={16} />
                <span className="nav__label">{label}</span>
              </a>
            );
          })}
        </nav>
        <div className="sidebar__footer">
          <ThemeToggle mode={themeMode} onChange={onThemeChange} />
          <LocaleToggle />
          <button type="button" className="btn btn--ghost" onClick={onLogout}>
            <LogOut size={16} />
            <span>{t("session.logout")}</span>
          </button>
        </div>
      </aside>
      <main className="main">
        <div className="frame">{children}</div>
      </main>
    </div>
  );
}
