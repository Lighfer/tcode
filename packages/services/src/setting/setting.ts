import type { AppSettings } from "@tcode/shared";
import type {
  ManagedSystemRoleEditorSnapshot,
  ManagedSystemRolePreset,
} from "./managedSystemRoleProjection.js";
import { ServiceChannels } from "@tcode/shared";
import { createServiceDescriptor } from "../descriptors.js";

export interface ISettingService {
  get(): Promise<AppSettings>;
  /** 读取用户级指令；缺失文件返回空内容，等待此前保存提交。 */
  getUserInstructions(): Promise<{ content: string; filePath: string }>;
  /** 保存 UTF-8 不超过共享上限的用户级指令，串行并原子替换。 */
  saveUserInstructions(content: string): Promise<{ filePath: string }>;
  update(
    patch: Partial<AppSettings>,
    expectedAccountSettings?: Pick<
      AppSettings,
      "providerFamilyDomain" | "providerFamilyConnectionSelections"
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
