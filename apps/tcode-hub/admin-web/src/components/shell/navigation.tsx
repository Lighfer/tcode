import {
  ApiOutlined,
  AppstoreAddOutlined,
  AppstoreOutlined,
  BarChartOutlined,
  CloudDownloadOutlined,
  DashboardOutlined,
  DesktopOutlined,
  NotificationOutlined,
  SettingOutlined,
  ShareAltOutlined,
  ThunderboltOutlined,
} from "../icons.js";
import type { ReactNode } from "react";
import type { RouteId } from "../../routes.js";

interface NavItem {
  readonly id: RouteId;
  readonly label: string;
  readonly icon: ReactNode;
}

interface NavGroup {
  /** 分组标题；概览不属于任何分组。 */
  readonly label: string | null;
  readonly items: readonly NavItem[];
}

export const NAV_GROUPS: readonly NavGroup[] = [
  { label: null, items: [{ id: "overview", label: "概览", icon: <DashboardOutlined /> }] },
  {
    label: "客户端",
    items: [
      { id: "presets", label: "模型配置", icon: <ApiOutlined /> },
      { id: "config", label: "客户端配置", icon: <SettingOutlined /> },
      { id: "scenes", label: "场景模板", icon: <AppstoreOutlined /> },
    ],
  },
  {
    label: "内容分发",
    items: [
      { id: "skills", label: "技能市场", icon: <ThunderboltOutlined /> },
      { id: "plugins", label: "插件市场", icon: <AppstoreAddOutlined /> },
      { id: "updates", label: "更新源", icon: <CloudDownloadOutlined /> },
      { id: "shares", label: "会话分享", icon: <ShareAltOutlined /> },
    ],
  },
  {
    label: "终端",
    items: [
      { id: "terminals", label: "终端管理", icon: <DesktopOutlined /> },
      { id: "messages", label: "消息推送", icon: <NotificationOutlined /> },
      { id: "usage", label: "使用统计", icon: <BarChartOutlined /> },
    ],
  },
];

const ITEMS = NAV_GROUPS.flatMap((group) => group.items);

/** 页面名称，用于标签页标题。 */
export function pageTitle(route: RouteId): string {
  return ITEMS.find((item) => item.id === route)?.label ?? "概览";
}

/** 页面在侧栏里的图标，概览的入口卡与侧栏保持一致。 */
export function navIcon(route: RouteId): ReactNode {
  return ITEMS.find((item) => item.id === route)?.icon;
}
