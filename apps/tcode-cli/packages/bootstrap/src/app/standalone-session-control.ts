import type { SessionId, SessionStorePort } from "@tcode/contracts";
import type { SessionControlBinding } from "@tcode/core/session-control";
import {
  createCliSessionControlRuntime,
  type CliSessionControlRuntime,
} from "../cli-session-control/index.js";
import type { TCodeApp, TCodeAppOptions } from "./types.js";

/**
 * 仅独立 CLI/TUI 装配独立会话控制；协议入口和子代理不得自行开启。
 */
export async function setupStandaloneSessionControl(input: {
  options: TCodeAppOptions;
  sessionId: SessionId;
  sessionStore: SessionStorePort;
  workingDirectory: string;
  createApp: (options: TCodeAppOptions) => Promise<TCodeApp>;
}): Promise<{
  runtime: CliSessionControlRuntime;
  binding: SessionControlBinding;
  provenance: "new-independent-root" | "unverified-history";
}> {
  const { options, sessionId, sessionStore, workingDirectory, createApp } = input;
  if (
    options.sessionControl ||
    options.runtimeConfig?.parentSessionId ||
    options.runtimeConfig?.workspaceIdentity
  ) {
    throw new Error("Standalone session control requires an independent local CLI root");
  }
  // borrowed 只说明 app.close 的责任；新建根已有唯一启动 owner，应保留 rename/send 能力。
  // resume 或复用历史 ID 不证明独立来源，不能因当前进程拿到 runtime 就把历史升级为可写目标。
  const provenance =
    options.resume !== true && !(await sessionStore.getSession(sessionId))
      ? ("new-independent-root" as const)
      : ("unverified-history" as const);
  const workspace = { kind: "cli" as const, workspacePath: workingDirectory };
  let runtime!: CliSessionControlRuntime;
  const bindRoot = (rootId: SessionId): SessionControlBinding => ({
    kind: "cli",
    control: runtime.control,
    context: () => ({
      callerId: rootId,
      rootSession: { ...workspace, sessionId: rootId },
      allowedScopes: [workspace],
      // 独立 CLI 的读取不要求 owner：list/read 可访问本机 CLI 会话库，写操作仍只看 allowedScopes。
      readAnyLocalSession: true,
    }),
  });
  runtime = createCliSessionControlRuntime({
    workspace,
    sessionStore,
    createRootApp: async (request) => {
      // 新根只借用基础设施和独立 CLI 配置，不展开 actor 的 runtimeConfig、yolo 或审批结果。
      const target = await createApp({
        sessionId: request.sessionId,
        resume: request.resume,
        traceContext: request.traceContext,
        sessionStore,
        sessionControl: bindRoot(request.sessionId),
        permissionBroker: options.permissionBroker,
        providerRegistry: options.providerRegistry,
        configuredDefaultModelSelection: options.configuredDefaultModelSelection,
        providerEndpointRoutingPort: options.providerEndpointRoutingPort,
        providerRuntimeHeadersPort: options.providerRuntimeHeadersPort,
        modelAdapter: options.modelAdapter,
        env: options.env,
        skipUserConfig: options.skipUserConfig,
        userConfigPath: options.userConfigPath,
        version: options.version,
        runtimeConfig: {
          workingDirectory: request.cwd,
          taskType: request.resume ? "fork" : "interactive",
          mode: "build",
        },
      });
      if (request.model) {
        try {
          await target.setModel(request.model);
        } catch (error) {
          await target.close?.();
          throw error;
        }
      }
      return target;
    },
  });
  return {
    runtime,
    binding: bindRoot(sessionId),
    provenance,
  };
}
