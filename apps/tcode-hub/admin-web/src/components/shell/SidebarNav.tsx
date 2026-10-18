import { LogoutOutlined, MenuFoldOutlined, MenuUnfoldOutlined } from "../icons.js";
import { Button } from "antd";
import type { MouseEvent } from "react";
import { routeToPath, type RouteId } from "../../routes.js";
import { BrandMark } from "./BrandMark.js";
import { NAV_GROUPS } from "./navigation.js";

interface SidebarNavProps {
  route: RouteId;
  /** 仅图标的窄导航；抽屉中始终展开。 */
  collapsed: boolean;
  /** 抽屉标题已经显示品牌时不再重复。 */
  showBrand?: boolean;
  onNavigate: (route: RouteId) => void;
  onLogout: () => void;
  /** 缺省时不显示收起按钮（抽屉与自动收起的宽度）。 */
  onToggleCollapsed?: () => void;
}

/** 带修饰键或非左键的点击交给浏览器处理，保留「新标签页打开」。 */
function isPlainClick(event: MouseEvent): boolean {
  return event.button === 0 && !(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey);
}

export function SidebarNav({
  route,
  collapsed,
  showBrand = true,
  onNavigate,
  onLogout,
  onToggleCollapsed,
}: SidebarNavProps) {
  return (
    <div className="sidebar-nav">
      {showBrand ? (
        <div className="sidebar-nav__brand">
          <BrandMark />
          {collapsed ? null : <span>TCode Hub</span>}
        </div>
      ) : null}
      <nav className="sidebar-nav__scroll" aria-label="主导航">
        {NAV_GROUPS.map((group) => (
          <div key={group.label ?? "root"} className="sidebar-nav__group">
            {group.label === null ? null : collapsed ? (
              <div className="sidebar-nav__divider" aria-hidden="true" />
            ) : (
              <div className="sidebar-nav__group-label">{group.label}</div>
            )}
            <ul className="sidebar-nav__list">
              {group.items.map((item) => (
                <li key={item.id}>
                  <a
                    className="sidebar-nav__item"
                    href={routeToPath(item.id)}
                    aria-current={item.id === route ? "page" : undefined}
                    aria-label={collapsed ? item.label : undefined}
                    title={collapsed ? item.label : undefined}
                    onClick={(event) => {
                      if (!isPlainClick(event)) return;
                      event.preventDefault();
                      onNavigate(item.id);
                    }}
                  >
                    <span className="sidebar-nav__icon" aria-hidden="true">
                      {item.icon}
                    </span>
                    {collapsed ? null : <span>{item.label}</span>}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>
      <div className="sidebar-nav__footer">
        <div className="sidebar-nav__account">
          <span className="sidebar-nav__avatar" aria-hidden="true">
            管
          </span>
          {collapsed ? null : <span className="sidebar-nav__account-name">管理员</span>}
          <Button
            type="text"
            size="small"
            icon={<LogoutOutlined />}
            aria-label="退出登录"
            title="退出登录"
            onClick={onLogout}
          />
        </div>
        {onToggleCollapsed ? (
          <Button
            type="text"
            size="small"
            icon={collapsed ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />}
            aria-label={collapsed ? "展开导航" : "收起导航"}
            aria-expanded={!collapsed}
            title={collapsed ? "展开导航" : "收起导航"}
            onClick={onToggleCollapsed}
          />
        ) : null}
      </div>
    </div>
  );
}
