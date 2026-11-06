import { cp, mkdir, mkdtemp, rm } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import type { SettingsSyncImportMode } from "@tcode/shared";
import { createServiceLogger } from "../logger/serviceLogger.js";
import {
  publishDirectoryOwned,
  createDirectoryLinkOwned,
  ownedImportFailure,
  type OwnedDirectoryImportReceipt,
} from "../fs/ownedDirectoryImport.js";
const log = createServiceLogger("settings-sync");
/** 保留原业务错误入口，外来内容冲突附在主错误之后。 */
export const pluginImportFailure = ownedImportFailure;
/** 插件导入准备私有副本，发布与回滚复用文件所有权工具；安装事实仍由原配置登记持有。 */
export async function importPluginDirectoryOwned(
  sourcePath: string,
  targetPath: string,
  mode: SettingsSyncImportMode,
): Promise<OwnedDirectoryImportReceipt> {
  await mkdir(dirname(targetPath), { recursive: true });
  if (mode === "symlink") return createDirectoryLinkOwned(sourcePath, targetPath);
  const stage = await mkdtemp(join(dirname(targetPath), `.${basename(targetPath)}-import-`));
  try {
    const payload = join(stage, "plugin");
    await cp(sourcePath, payload, { recursive: true, errorOnExist: true, force: false });
    return await publishDirectoryOwned(payload, targetPath);
  } finally {
    await rm(stage, { recursive: true, force: true }).catch((error: unknown) =>
      log.warn(undefined, "插件导入临时目录清理失败", { path: stage, errorMessage: String(error) }),
    );
  }
}
