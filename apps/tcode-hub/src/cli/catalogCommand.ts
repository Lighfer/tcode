import { readFile } from "node:fs/promises";
import {
  CatalogError,
  describePublishedRelease,
  publishBuiltinRelease,
  removePublishedRelease,
} from "../catalog/builtinRelease.js";
import type { HubContext } from "../context.js";
import { CliOperationError, CliUsageError, requireArg, type CliCommand } from "./command.js";

const CLIENT_RULE_HINT =
  "客户端只应用 revision 高于自身已有目录的版本，请保证 revision 高于客户端内置版本并逐次递增";

async function publish(hub: HubContext, file: string): Promise<void> {
  let text: string;
  try {
    text = await readFile(file, "utf8");
  } catch {
    throw new CliOperationError(`无法读取文件: ${file}`);
  }
  try {
    const result = await publishBuiltinRelease(hub.paths, text);
    console.log(
      result.outcome === "unchanged"
        ? `内置模型目录 revision ${result.revision} 已发布且内容一致，无需更新`
        : `已发布内置模型目录 revision ${result.revision}（此前${result.previousRevision === null ? "未发布" : `为 ${result.previousRevision}`}）。${CLIENT_RULE_HINT}`,
    );
  } catch (error) {
    if (error instanceof CatalogError) throw new CliOperationError(error.message);
    throw error;
  }
}

async function show(hub: HubContext): Promise<void> {
  const state = await describePublishedRelease(hub.paths);
  if (state.kind === "missing") {
    console.log("尚未发布内置模型目录，客户端使用自身内置目录");
    return;
  }
  if (state.kind === "invalid") {
    console.log(`已发布的文件无法解析，客户端会忽略它: ${state.reason}`);
    return;
  }
  const { catalog } = state;
  console.log(
    [
      `已发布内置模型目录 revision ${catalog.revision}`,
      `文件大小: ${(catalog.sizeBytes / 1024).toFixed(1)} KB，更新时间: ${new Date(catalog.updatedAt).toLocaleString("zh-CN", { hour12: false })}`,
      `Provider 模板 (${catalog.templates.length}): ${catalog.templates.map((template) => `${template.id}(${template.name})`).join("、") || "无"}`,
      `固定 Provider (${catalog.providerIds.length}): ${catalog.providerIds.join("、") || "无"}`,
      `模型规则: ${catalog.modelRuleCount} 条`,
    ].join("\n"),
  );
}

/**
 * 内置模型目录的发布入口：管理员编辑好目录文件后执行 `catalog publish`，
 * Hub 用与客户端相同的解码规则校验通过才会发布，避免下发客户端无法解析的目录。
 */
export const catalogCommand: CliCommand = {
  name: "catalog",
  usage: [
    "catalog publish <目录文件>     校验并发布内置模型目录（客户端下次刷新时应用）",
    "catalog show                   查看已发布的内置模型目录",
    "catalog remove                 取消发布，客户端继续使用自身已有目录",
  ],
  async run(args, hub) {
    const action = requireArg(args, 0, "publish | show | remove");
    if (action === "publish") return publish(hub, requireArg(args, 1, "目录文件路径"));
    if (action === "show") return show(hub);
    if (action !== "remove") throw new CliUsageError(`未知子命令: ${action}`);
    console.log(
      (await removePublishedRelease(hub.paths))
        ? "已取消发布内置模型目录"
        : "当前未发布内置模型目录，无需取消",
    );
  },
};
