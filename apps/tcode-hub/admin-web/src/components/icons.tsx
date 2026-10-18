import {
  ApiOutlined as Api,
  AppstoreAddOutlined as AppstoreAdd,
  AppstoreOutlined as Appstore,
  ArrowDownOutlined as ArrowDown,
  ArrowUpOutlined as ArrowUp,
  BarChartOutlined as BarChart,
  CheckOutlined as Check,
  ClearOutlined as Clear,
  CloseOutlined as Close,
  CloudDownloadOutlined as CloudDownload,
  CopyOutlined as Copy,
  DashboardOutlined as Dashboard,
  DeleteOutlined as Delete,
  DesktopOutlined as Desktop,
  DownOutlined as Down,
  DownloadOutlined as Download,
  ExclamationCircleFilled as ExclamationCircle,
  LoadingOutlined as Loading,
  LogoutOutlined as Logout,
  MenuFoldOutlined as MenuFold,
  MenuOutlined as Menu,
  MenuUnfoldOutlined as MenuUnfold,
  NotificationOutlined as Notification,
  PlusOutlined as Plus,
  QuestionCircleOutlined as QuestionCircle,
  ReloadOutlined as Reload,
  SendOutlined as Send,
  SettingOutlined as Setting,
  ShareAltOutlined as ShareAlt,
  ThunderboltOutlined as Thunderbolt,
  UploadOutlined as Upload,
  WarningFilled as Warning,
} from "@ant-design/icons";
import type { ComponentProps, ComponentType } from "react";

type IconProps = ComponentProps<typeof Api>;

/**
 * 管理端的图标都只起装饰作用：antd 图标默认带英文 aria-label（如 "reload"），
 * 会混进按钮与链接的可访问名称，所以统一对辅助技术隐藏；需要名称的控件在自身上声明。
 */
function decorative(Icon: ComponentType<IconProps>): ComponentType<IconProps> {
  return function DecorativeIcon(props: IconProps) {
    return <Icon aria-hidden {...props} />;
  };
}

export const ApiOutlined = decorative(Api);
export const AppstoreAddOutlined = decorative(AppstoreAdd);
export const AppstoreOutlined = decorative(Appstore);
export const ArrowDownOutlined = decorative(ArrowDown);
export const ArrowUpOutlined = decorative(ArrowUp);
export const BarChartOutlined = decorative(BarChart);
export const CheckOutlined = decorative(Check);
export const ClearOutlined = decorative(Clear);
export const CloseOutlined = decorative(Close);
export const CloudDownloadOutlined = decorative(CloudDownload);
export const CopyOutlined = decorative(Copy);
export const DashboardOutlined = decorative(Dashboard);
export const DeleteOutlined = decorative(Delete);
export const DesktopOutlined = decorative(Desktop);
export const DownOutlined = decorative(Down);
export const DownloadOutlined = decorative(Download);
export const ExclamationCircleFilled = decorative(ExclamationCircle);
export const LoadingOutlined = decorative(Loading);
export const LogoutOutlined = decorative(Logout);
export const MenuFoldOutlined = decorative(MenuFold);
export const MenuOutlined = decorative(Menu);
export const MenuUnfoldOutlined = decorative(MenuUnfold);
export const NotificationOutlined = decorative(Notification);
export const PlusOutlined = decorative(Plus);
export const QuestionCircleOutlined = decorative(QuestionCircle);
export const ReloadOutlined = decorative(Reload);
export const SendOutlined = decorative(Send);
export const SettingOutlined = decorative(Setting);
export const ShareAltOutlined = decorative(ShareAlt);
export const ThunderboltOutlined = decorative(Thunderbolt);
export const UploadOutlined = decorative(Upload);
export const WarningFilled = decorative(Warning);
