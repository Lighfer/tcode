import type {
  DataSyncContentHashesResult,
  DataSyncImportItem,
  DataSyncImportResult,
  DataSyncListResult,
  DataSyncWorkspaceMapping,
  RemoteSyncWriteAccessResult,
  UserConfigSyncCategory,
  UserConfigSyncPayloadMap,
  DeviceSyncResult,
  DeviceSyncState,
} from "@tcode/shared";
import { ServiceChannels } from "@tcode/shared";
import { createServiceDescriptor } from "../descriptors.js";

/** 分类内部统一形状；实例只读写自身环境，不持有另一端或同步队列。 */
export interface IDataSyncCategoryService<TPayload> {
  listSyncItems(): Promise<DataSyncListResult>;
  getSyncContentHashes(params: {
    keys: string[];
    targetHomeDir?: string;
    workspace?: DataSyncWorkspaceMapping;
  }): Promise<DataSyncContentHashesResult>;
  checkSyncWriteAccess(): Promise<RemoteSyncWriteAccessResult>;
  exportSyncItems(params: {
    keys: string[];
    workspace?: DataSyncWorkspaceMapping;
  }): Promise<TPayload>;
  importSyncItems(params: {
    payload: TPayload;
    items: DataSyncImportItem[];
  }): Promise<DataSyncImportResult>;
}

/** 六类用户配置共用一个RPC通道；category来自外部，目标端严格校验并分派。 */
export interface IUserConfigSyncService {
  listSyncItems(params: { category: UserConfigSyncCategory }): Promise<DataSyncListResult>;
  getSyncContentHashes(params: {
    category: UserConfigSyncCategory;
    keys: string[];
    targetHomeDir?: string;
    workspace?: DataSyncWorkspaceMapping;
  }): Promise<DataSyncContentHashesResult>;
  checkSyncWriteAccess(params: {
    category: UserConfigSyncCategory;
  }): Promise<RemoteSyncWriteAccessResult>;
  exportSyncItems<C extends UserConfigSyncCategory>(params: {
    category: C;
    keys: string[];
    workspace?: DataSyncWorkspaceMapping;
  }): Promise<UserConfigSyncPayloadMap[C]>;
  importSyncItems<C extends UserConfigSyncCategory>(params: {
    category: C;
    payload: UserConfigSyncPayloadMap[C];
    items: DataSyncImportItem[];
  }): Promise<DataSyncImportResult>;
}

export const IUserConfigSyncService = createServiceDescriptor<IUserConfigSyncService>(
  ServiceChannels.UserConfigSync,
);

/** 本机Host记录用户发起同步的结果；key是既有远端hostIdentity，不保存SourceServer实体。 */
export interface IDeviceSyncStateService {
  getDeviceSyncStates(): Promise<Record<string, DeviceSyncState>>;
  recordDeviceSyncResult(params: {
    hostIdentity: string;
    result: DeviceSyncResult;
  }): Promise<DeviceSyncState>;
}
export const IDeviceSyncStateService = createServiceDescriptor<IDeviceSyncStateService>(
  ServiceChannels.DeviceSyncState,
);
