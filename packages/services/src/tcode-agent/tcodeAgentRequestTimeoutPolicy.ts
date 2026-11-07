import { tcodeProtocolMethods } from "@tcode/shared";

/**
 * 请求超时后只失败该请求、不回收 Agent 进程的协议方法，及其保留连接的原因。
 *
 * 其余方法超时说明协议链路已不可信，由进程管理器回收进程树，避免后续请求反复卡在超时窗口。
 * 这里的方法本身会合法地长时间等待，超时不代表 Agent 失去响应：
 * - 取消通知是尽力而为的控制面；
 * - 插件页面调用可能停在权限确认上，用户暂时没处理不能拖垮整个 Agent 连接。
 */
const KEEP_CLIENT_ON_TIMEOUT: ReadonlyMap<string, string> = new Map([
  [tcodeProtocolMethods.workspaceCancelGenerateText, "取消通知超时，保留连接（尽力而为的控制面）"],
  [
    tcodeProtocolMethods.mcpUiCallTool,
    "插件页面调用超时，仅终止该次调用并保留连接（权限确认等待可能超过请求期限）",
  ],
]);

/** 超时后应保留 Agent 连接时返回原因，需要回收时返回 `undefined`。 */
export function resolveRequestTimeoutKeepReason(method: string): string | undefined {
  return KEEP_CLIENT_ON_TIMEOUT.get(method);
}
