import type { ToolEntry } from "../types.js";

/**
 * 插件页面调用预授权的判定依据，只用于日志和测试断言。
 *
 * - `read-only-hint`：MCP 服务声明该工具只读。
 * - `app-only-bridge`：工具只对页面开放，未声明只读性，且入参不含路径语义。
 */
export type AppPanelPreapprovalReason = "read-only-hint" | "app-only-bridge";

/**
 * 派生一份“只读、无需确认”的工具条目，仅供插件页面调用的权限判定使用。
 *
 * 原因：`createMcpToolEntry` 把所有 MCP 工具固定为 `needsApproval = true`，页面对同一插件服务的
 * 只读调用和后台桥接调用因此在默认模式下逐次弹卡片。预授权只替换“模式默认判定”的输入，
 * 返回值仍交给原有权限链，项目拒绝/询问规则、会话规则和 Hook 的优先级不变。
 *
 * 不修改入参，也不改变风险等级、副作用范围和破坏性声明；调用方负责在独立计划模式下不使用本函数。
 */
export function withAppPanelPreapproval(entry: ToolEntry): ToolEntry {
  return {
    ...entry,
    metadata: { ...entry.metadata, readOnly: true, needsApproval: false },
    permission: { ...entry.permission, needsApproval: false },
  };
}
