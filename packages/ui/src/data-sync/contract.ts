import type { IServiceAccessor, ProviderSettingsView } from "@tcode/services";
import type {
  DataSyncWorkspaceMapping,
  DeviceSyncResult,
  ProviderProvisioningLaneStatus,
  RemoteTarget,
  UserConfigSyncCategory,
} from "@tcode/shared";
import type { WorkspaceTabState } from "@/store/tabStore.js";
import type { LucideIcon } from "lucide-react";
import type { IDataSyncCategoryService } from "@tcode/services";

export type DataSyncCategoryId = UserConfigSyncCategory;
/** 现有连接注册表的只读展示；remoteSessionId路由，hostIdentity仅记录上次结果。 */
export interface DataSyncDeviceSummary {
  remoteSessionId: string;
  hostIdentity?: string;
  name: string;
  description: string;
  remoteKind?: RemoteTarget["kind"];
}
export interface DataSyncDialogProps {
  open: boolean;
  /** 最小化只隐藏模态内容，保留推送 owner。 */
  minimized?: boolean;
  onMinimizedChange?(minimized: boolean): void;
  device: DataSyncDeviceSummary;
  online: boolean;
  sourceServices: IServiceAccessor | undefined;
  targetServices: IServiceAccessor | undefined;
  initialCategory?: DataSyncCategoryId;
  workspace?: DataSyncWorkspaceMapping;
  workspaceTabs?: readonly WorkspaceTabState[];
  onOpenChange(open: boolean): void;
  onPushFinished(result: DeviceSyncResult): void | Promise<void>;
}

/** 窗口内同步入口的意图；已有弹窗时恢复该实例，不替换它的设备。 */
export interface DataSyncDialogRequest {
  device: DataSyncDeviceSummary & { key: string };
  initialCategory?: DataSyncCategoryId;
  workspace?: DataSyncWorkspaceMapping;
}

/** 弹窗给安装编排的单项停止端口，不表示整个同步操作可取消。 */
export interface DataSyncPushControl {
  setStoppable(key: string, stop: (() => void) | null): void;
}
export interface DataSyncAfterPushContext {
  remoteSessionId: string;
  /** null为本机目标；缺省沿当前远端，反向导入不能用本机服务刷新远端路径。 */
  targetRemoteSessionId?: string | null;
  targetServices: IServiceAccessor;
  workspaceTabs?: readonly WorkspaceTabState[];
}
/** 六类比较/导入的服务端口；模型只读区不注册为分类适配器。 */
export interface DataSyncCategoryAdapter {
  id: DataSyncCategoryId;
  icon: LucideIcon;
  getService(
    services: IServiceAccessor,
    control?: DataSyncPushControl,
  ): IDataSyncCategoryService<unknown>;
  maxBatchBytes?: number;
  afterPush?(context: DataSyncAfterPushContext): Promise<void>;
}
export interface DataSyncDialogControllerParams {
  categories: readonly DataSyncCategoryAdapter[];
  remoteSessionId: string;
  targetRemoteSessionId?: string | null;
  sourceServices: IServiceAccessor | undefined;
  targetServices: IServiceAccessor | undefined;
  online: boolean;
  workspaceTabs?: readonly WorkspaceTabState[];
  workspace?: DataSyncWorkspaceMapping;
  onPushFinished(result: DeviceSyncResult): void | Promise<void>;
}
export type {
  DataSyncWorkspaceMapping,
  DeviceSyncResult,
  IServiceAccessor,
  ProviderSettingsView,
  ProviderProvisioningLaneStatus,
};
