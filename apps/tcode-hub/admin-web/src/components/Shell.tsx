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
  Monitor,
  Send,
  Menu,
  X,
  BarChart3,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useI18n } from "../i18n/index.js";
import type { MessageKey } from "../i18n/zh.js";
import { routeToPath, type RouteId } from "../routes.js";

const NAV_ICONS: Readonly<Record<RouteId, LucideIcon>> = {
  overview: LayoutDashboard,
  config: SlidersHorizontal,
  scenes: LayoutTemplate,
  presets: BrainCircuit,
  plugins: Puzzle,
  skills: Boxes,
  shares: Share2,
  updates: HardDriveUpload,
  terminals: Monitor,
  usage: BarChart3,
  messages: Send,
};
const NAV_GROUPS: ReadonlyArray<{ title: string; routes: readonly RouteId[] }> = [
  { title: "工作台", routes: ["overview"] },
  { title: "客户端与模型", routes: ["config", "presets", "scenes"] },
  { title: "内容分发", routes: ["skills", "plugins", "updates", "shares"] },
  { title: "终端运营", routes: ["terminals", "usage", "messages"] },
];
interface ShellProps {
  route: RouteId;
  onNavigate: (route: RouteId) => void;
  onLogout: () => void;
  children: ReactNode;
}
export function Shell({ route, onNavigate, onLogout, children }: ShellProps) {
  const { t } = useI18n();
  const [navigationOpen, setNavigationOpen] = useState(false);
  const currentLabel = t(("nav." + route) as MessageKey);
  return (
    <div className="shell">
      <aside className="sidebar" data-expanded={navigationOpen}>
        <div className="brand">
          <img className="brand__mark" src="/admin/favicon.svg" alt="" />
          <div>
            <div className="brand__title">TCode Hub</div>
            <div className="brand__subtitle">内网管理台</div>
          </div>
          <button
            type="button"
            className="btn btn--icon sidebar__toggle"
            aria-label={navigationOpen ? "收起导航" : "展开导航"}
            aria-expanded={navigationOpen}
            aria-controls="admin-navigation"
            onClick={() => setNavigationOpen((open) => !open)}
          >
            {navigationOpen ? <X size={18} /> : <Menu size={18} />}
          </button>
        </div>
        <nav id="admin-navigation" className="nav" aria-label="管理台导航">
          {NAV_GROUPS.map((group) => (
            <section className="nav__group" key={group.title}>
              <h2 className="nav__group-title">{group.title}</h2>
              {group.routes.map((id) => {
                const Icon = NAV_ICONS[id];
                const label = t(("nav." + id) as MessageKey);
                return (
                  <a
                    key={id}
                    className="nav__item"
                    href={routeToPath(id)}
                    aria-current={id === route ? "page" : undefined}
                    onClick={(event) => {
                      if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0)
                        return;
                      event.preventDefault();
                      setNavigationOpen(false);
                      onNavigate(id);
                    }}
                  >
                    <Icon size={18} />
                    <span className="nav__label">{label}</span>
                  </a>
                );
              })}
            </section>
          ))}
        </nav>
      </aside>
      <main className="main">
        <div className="shell__topbar">
          <span className="shell__breadcrumb">
            管理台<span aria-hidden="true"> / </span>
            <strong>{currentLabel}</strong>
          </span>
          <button type="button" className="btn btn--ghost" onClick={onLogout}>
            <LogOut size={16} />
            退出登录
          </button>
        </div>
        <div className="frame">{children}</div>
      </main>
    </div>
  );
}
