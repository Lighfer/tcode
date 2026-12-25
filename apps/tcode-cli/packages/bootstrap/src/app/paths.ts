import { basename, join } from "node:path";
import { resolveProjectMemoryRoot } from "@tcode/core";
export { projectIdFromDirectory } from "@tcode/core";

export function getCliStorageRoot(storageRoot: string): string {
  return basename(storageRoot) === "cli" ? storageRoot : join(storageRoot, "cli");
}

/** 桌面和远端 Host 只指定项目记忆的数据根。独立 CLI 保留自身的存储配置。 */
export function getProjectMemoryCliRoot(
  cliStorageRoot: string,
  env: Record<string, string | undefined> = process.env,
): string {
  const dataBaseDir = env.TCODE_DATA_BASE_DIR?.trim();
  return dataBaseDir ? join(dataBaseDir, ".tcode", "cli") : cliStorageRoot;
}

/** 子代理输出目录（output.txt、metadata.json）的根；runtime 写入与子代理投影读取共用。 */
export function getSubagentOutputRootDir(cliStorageRoot: string): string {
  return join(cliStorageRoot, "agents");
}

export function getPluginStorageRoot(cliStorageRoot: string): string {
  return join(cliStorageRoot, "plugins");
}

export function getModelIoDir(cliStorageRoot: string, isDevelopment: boolean): string {
  return join(cliStorageRoot, isDevelopment ? "debug" : "rollout");
}

export function getProjectMemoryRoot(
  cliStorageRoot: string,
  workingDirectory: string,
  workspaceIdentity?: string,
): string {
  return resolveProjectMemoryRoot({
    cliStorageRoot,
    workspaceIdentity,
    workspacePath: workingDirectory,
  });
}
