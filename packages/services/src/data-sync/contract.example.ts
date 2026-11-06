import type { IUserConfigSyncService } from "./contract.js";

/** 先比较确认选择，再从来源导出并让目标端执行createOnly冲突检查。 */
export async function exampleSyncCommands(
  source: IUserConfigSyncService,
  target: IUserConfigSyncService,
  keys: string[],
): Promise<void> {
  const payload = await source.exportSyncItems({ category: "commands", keys });
  const access = await target.checkSyncWriteAccess({ category: "commands" });
  if (!access.ok) throw new Error(access.error ?? access.path);
  await target.importSyncItems({
    category: "commands",
    payload,
    items: keys.map((key) => ({ key, mode: "createOnly" })),
  });
}
