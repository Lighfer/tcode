import type { AppSettings } from "@tcode/shared";
import type {
  ManagedSystemRoleEditorSnapshot,
  ManagedSystemRolePreset,
} from "./managedSystemRoleProjection.js";
import { ServiceChannels } from "@tcode/shared";
import { createServiceDescriptor } from "../descriptors.js";

/** Host 私有装配端口：只读取本机已提交目录，禁止递归读取设置或网络。 */
export type WorkspaceSettingsProjection = Pick<
  AppSettings,
  "lastWorkspaceSession" | "recentProjects" | "lastActiveTabIndex"
>;

/** 写锁内发现连接快照已过期。此时尚未提交，调用方不能回滚其他窗口的设置。 */
export class AccountConnectionConflictError extends Error {}

/** 只提取连接写入所需的本机快照，未记录过版本的旧设置按 0 比较。 */
export function accountSettingsSnapshot(settings: AppSettings) {
  return {
    providerFamilyDomain: settings.providerFamilyDomain,
    providerFamilyConnectionSelections: settings.providerFamilyConnectionSelections ?? {},
    providerFamilyDomainUpdatedAt: settings.providerFamilyDomainUpdatedAt ?? 0,
  };
}

export interface ISettingService {
  get(): Promise<AppSettings>;
  /** 读取用户级指令；缺失文件返回空内容，等待此前保存提交。 */
  getUserInstructions(): Promise<{ content: string; filePath: string }>;
  /** 保存 UTF-8 不超过共享上限的用户级指令，串行并原子替换。 */
  saveUserInstructions(content: string): Promise<{ filePath: string }>;
  /** 写入完整连接映射时必须传入目标端的原值和操作版本，旧文件的初始版本为 0。 */
  update(
    patch: Partial<AppSettings>,
    expectedAccountSettings?: Pick<
      AppSettings,
      | "providerFamilyDomain"
      | "providerFamilyConnectionSelections"
      | "providerFamilyDomainUpdatedAt"
    >,
  ): Promise<void>;
  /** Change the data base directory: copy data from old → new location, then persist the setting. */
  updateDataBaseDir(newDir: string | undefined): Promise<void>;
  ensureDefaultProject(homedir: string): Promise<{ path: string; created: boolean }>;
  readManagedSystemRoleContent(): Promise<ManagedSystemRoleEditorSnapshot>;
  writeManagedSystemRoleContent(
    content: string,
    options?: { presetId?: string | null },
  ): Promise<void>;
  createManagedSystemRolePreset(input: {
    name: string;
    content: string;
  }): Promise<ManagedSystemRolePreset>;
  updateManagedSystemRolePreset(input: {
    id: string;
    content: string;
  }): Promise<ManagedSystemRolePreset>;
  deleteManagedSystemRolePreset(id: string): Promise<void>;
}

export type {
  ManagedSystemRoleEditorSnapshot,
  ManagedSystemRolePreset,
} from "./managedSystemRoleProjection.js";

export const ISettingService = createServiceDescriptor<ISettingService>(ServiceChannels.Setting);
