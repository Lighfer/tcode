import type { TCodeBrowserExecuteParams } from "@tcode/shared";
import type { BrowserAmbientContextExecutor } from "./tcodeAgentBrowserAmbientContext.js";

/** Host 在当前会话上下文中可提供的默认 workspace 事实。 */
interface BrowserExecuteRelayDefaults {
  workspaceKey: string;
  workspacePath: string;
  workspaceIdentity?: string;
}

type BrowserExecuteRelayInput = Parameters<BrowserAmbientContextExecutor["execute"]>[0];

/**
 * 把 Agent 经 interaction/browserExecute 发来的已校验参数，构造成 Host 浏览器执行器的入参。
 *
 * 这里只做中继：协议 schema 接受的每个字段都必须出现在结果里。
 * controlScopeId 由 CLI 的 BrowserControlBroker 分配，openScope、业务命令与 releaseScope
 * 都依赖它；Main 收不到时会拒绝建立 scope，该后端上的全部 tab 命令随之失败。
 * 因此必须原样转发，缺省时不补造，旧调用方保持兼容。
 */
export function buildBrowserExecuteRelayInput(
  params: TCodeBrowserExecuteParams,
  defaults: BrowserExecuteRelayDefaults,
): BrowserExecuteRelayInput {
  const workspaceIdentity = params.workspaceIdentity ?? defaults.workspaceIdentity;
  return {
    requestId: params.requestId,
    ...(params.controlScopeId ? { controlScopeId: params.controlScopeId } : {}),
    ...(params.browserId ? { browserId: params.browserId } : {}),
    ...(params.browserGeneration !== undefined
      ? { browserGeneration: params.browserGeneration }
      : {}),
    sessionId: params.sessionId,
    ...(params.turnId ? { turnId: params.turnId } : {}),
    workspaceKey: params.workspaceKey ?? defaults.workspaceKey,
    workspacePath: params.workspacePath ?? defaults.workspacePath,
    ...(workspaceIdentity ? { workspaceIdentity } : {}),
    ...(params.remoteSessionId ? { remoteSessionId: params.remoteSessionId } : {}),
    clientMode: params.clientMode ?? "desktop-continuous",
    sessionContext: params.sessionContext ?? "live",
    command: params.command,
  };
}
