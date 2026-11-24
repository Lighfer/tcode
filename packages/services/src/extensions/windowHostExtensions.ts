import { join } from "node:path";
import { Emitter, type MessagePortLike } from "@tcode/rpc";
import {
  grantsCover,
  type ExtensionHostStatus,
  type ExtensionLogEntry,
  type ExtensionLogsSnapshot,
  type ExtensionWindowToMainMessage,
  type MainToExtensionWindowMessage,
} from "@tcode/shared/extension-host";
import type { PluginSandboxHandle, PluginSandboxRegisterInput } from "@tcode/shared/mcp-apps";
import type { IPluginManagementService } from "#src/plugins/pluginManagement.js";
import type { IModelSelectionService } from "#src/model-provider/providerFacadeServices.js";
import type { PluginMutationSucceededEvent } from "#src/plugins/pluginManagementService.js";
import type { PluginUserOptionsReader } from "#src/tcode-agent/pluginHostQueriesClient.js";
import type { ITCodeAgentService } from "#src/tcode-agent/tcodeAgent.js";
import type { AppControlServiceHandle } from "#src/app-control/contract.js";
import { createServiceLogger } from "#src/logger/serviceLogger.js";
import {
  createCapabilityHandlers,
  type CapabilityGrantFacts,
} from "#src/extensions/capabilityGateway.js";
import { createHostConnectionManager } from "#src/extensions/hostConnection.js";
import { createContextPump } from "#src/extensions/contextPump.js";
import { createExtensionDraftRelay } from "#src/extensions/draftRelay.js";
import { createEnvState } from "#src/extensions/envState.js";
import { createGenerationPump } from "#src/extensions/generationPump.js";
import { createModelsBackend } from "#src/extensions/modelsBackend.js";
import { createMentionItemsRouter } from "#src/extensions/mentionItems.js";
import { createAuditLog } from "#src/extensions/auditLog.js";
import { createGrantsStore } from "#src/extensions/grantsStore.js";
import { createGrantRequestRelay } from "#src/extensions/grantRequestRelay.js";
import { createNotificationRelay } from "#src/extensions/notificationRelay.js";
import { createPluginProjects } from "#src/extensions/pluginProjects.js";
import { createSessionsBackend } from "#src/extensions/sessionsBackend.js";
import { createSessionReads } from "#src/extensions/sessionReads.js";
import { createSessionControls } from "#src/extensions/sessionControls.js";
import type { ExtensionTaskRowsSource } from "#src/extensions/sessionListPump.js";
import { createSettingsBackend } from "#src/extensions/settingsBackend.js";
import { createExtensionViewRelay } from "#src/extensions/viewRelay.js";
import { createWorkbenchState } from "#src/extensions/workbenchState.js";
import type {
  ExtensionsContributionsMessage,
  IExtensionsService,
} from "#src/extensions/contract.js";
import type { IExtensionViewsService } from "#src/extensions/views/contract.js";
import type { IExtensionGrantsService } from "#src/extensions/grants/contract.js";
import type { IProjectService } from "#src/project/contract.js";
import { createStaticInventory } from "#src/extensions/windowHostInventory.js";
import { createWindowHostRpcServices } from "#src/extensions/windowHostRpcServices.js";

export interface WindowHostExtensionsDeps {
  pluginManagement: Pick<IPluginManagementService, "listPlugins" | "configurePlugin">;
  agent: ITCodeAgentService;
  taskRows?: ExtensionTaskRowsSource;
  registerSandbox?: (input: PluginSandboxRegisterInput) => Promise<PluginSandboxHandle>;
  inventoryWorkspacePath: string;
  userOptionsReader: PluginUserOptionsReader | undefined;
  appControl: AppControlServiceHandle | undefined;
  projects: Pick<IProjectService, "readProjects" | "saveProject">;
  modelSelection?: Pick<IModelSelectionService, "getView">;
  dataDir: string;
  postToMain(message: ExtensionWindowToMainMessage): void;
}

export interface WindowHostExtensions {
  readonly service: IExtensionsService;
  readonly viewsService: IExtensionViewsService;
  readonly grantsService: IExtensionGrantsService;
  announceReady(): void;
  receiveControl(
    message: MainToExtensionWindowMessage,
    port?: { port: MessagePortLike; onClose(listener: () => void): void },
  ): void;
  refreshInventory(change?: PluginMutationSucceededEvent): void;
  dispose(): void;
}

export function createWindowHostExtensions(deps: WindowHostExtensionsDeps): WindowHostExtensions {
  const logger = createServiceLogger("extensions");
  const contributions = new Emitter<ExtensionsContributionsMessage>();
  const hostStatus = new Emitter<ExtensionHostStatus>();
  const logs = new Emitter<ExtensionLogEntry[]>();
  const logRequests = new Map<
    string,
    { resolve(snapshot: ExtensionLogsSnapshot): void; reject(error: Error): void }
  >();
  let staticChain: Promise<void> = Promise.resolve();
  let disposed = false;
  let hostManager: ReturnType<typeof createHostConnectionManager> | null = null;
  const currentConnection = () => hostManager?.getConnection() ?? null;

  const workbench = createWorkbenchState();
  const env = createEnvState();
  const contextPump = createContextPump({ agent: deps.agent, workbench, logger });
  const generationPump = createGenerationPump({ agent: deps.agent, workbench, logger });
  const grants = createGrantsStore({ filePath: join(deps.dataDir, "grants.json"), logger });
  const audit = createAuditLog({ dir: join(deps.dataDir, "audit"), logger });
  const sessions = createSessionsBackend({
    appControl: deps.appControl,
    currentGen: () => currentConnection()?.gen ?? null,
    covers: (pluginId, grant) => grants.covers(pluginId, grant),
    audit,
    logger,
  });
  const grantFactsChanged = new Emitter<void>();
  const grantsSubscription = grants.onDidChange(() => grantFactsChanged.fire());

  const inventory = createStaticInventory({
    pluginManagement: deps.pluginManagement,
    inventoryWorkspacePath: deps.inventoryWorkspacePath,
    grants,
    sessions,
    audit,
    currentGen: () => currentConnection()?.gen ?? null,
    logger,
    isDisposed: () => disposed,
    onStaticPublished(nextTable) {
      contributions.fire({ kind: "static", table: nextTable });
      grantFactsChanged.fire();
    },
  });

  const views = createExtensionViewRelay({
    connection: () => {
      const conn = currentConnection();
      return conn ? { gen: conn.gen, host: conn.host } : null;
    },
    staticTable: inventory.getTable,
    workbench,
    ...(deps.registerSandbox ? { registerSandbox: deps.registerSandbox } : {}),
    logger,
  });
  const settings = createSettingsBackend({
    reader: deps.userOptionsReader,
    pluginManagement: deps.pluginManagement,
    inventoryWorkspacePath: deps.inventoryWorkspacePath,
    logger,
  });
  const drafts = createExtensionDraftRelay({ logger });
  const provideMentionItems = createMentionItemsRouter({
    staticTable: inventory.getTable,
    connection: () => {
      const conn = currentConnection();
      return conn ? { gen: conn.gen, host: conn.host } : null;
    },
    agent: deps.agent,
    logger,
  });
  const reads = createSessionReads({
    agent: deps.agent,
    sessions,
    taskRows: deps.taskRows,
    localSourceServerId: () => deps.appControl?.sourceServerId,
    currentGen: () => currentConnection()?.gen ?? null,
    controlScope: (pluginId, session) => controls.assertScope(pluginId, session),
    logger,
  });
  const models = createModelsBackend({ modelSelection: deps.modelSelection, logger });
  const grantState = (pluginId: string) =>
    grants.snapshot().plugins.find((plugin) => plugin.pluginId === pluginId);
  const grantRequests = createGrantRequestRelay({ state: grantState, logger });
  const notifications = createNotificationRelay({
    staticTable: inventory.getTable,
    grantState,
    logger,
  });
  const pluginProjects = createPluginProjects({
    projects: deps.projects,
    plugin(pluginId) {
      const entry = inventory.getTable().plugins.find((plugin) => plugin.pluginId === pluginId);
      if (!entry) return null;
      const dataPath = inventory
        .getDeclarations()
        ?.plugins.find((plugin) => plugin.pluginId === pluginId)?.dataPath;
      return { name: entry.name, ...(dataPath ? { dataPath } : {}) };
    },
    sourceServerId: () => deps.appControl?.sourceServerId,
    logger,
  });
  const grantFacts: CapabilityGrantFacts = {
    declared(pluginId) {
      const extension = inventory
        .getTable()
        .plugins.find((plugin) => plugin.pluginId === pluginId)?.extension;
      return extension?.state === "ok"
        ? { grants: extension.grants, protocols: extension.protocols }
        : null;
    },
    granted: (pluginId, grant) => grants.covers(pluginId, grant),
    onDidChange: grantFactsChanged.event,
  };
  const controls = createSessionControls({
    agent: deps.agent,
    reads,
    sessions,
    pluginProjects,
    fullAccess(pluginId) {
      const declared = grantFacts.declared(pluginId);
      if (!declared || !grantsCover(declared.grants, "sessions.fullAccess")) return "not-declared";
      return grants.covers(pluginId, "sessions.fullAccess") ? "granted" : "not-granted";
    },
    logger,
  });
  const handlers = createCapabilityHandlers({
    workbench,
    env,
    context: contextPump,
    generation: generationPump,
    models,
    views,
    settings,
    sessions,
    pluginProjects,
    reads,
    controls,
    drafts,
    grantRequests,
    notifications,
  });

  const enqueueStatic = (label: string, task: () => Promise<void>): Promise<void> => {
    const run = staticChain.then(task);
    staticChain = run.catch((error: unknown) => {
      logger.warn(undefined, `${label} failed`, {
        message: error instanceof Error ? error.message : String(error),
      });
    });
    return run;
  };

  const pushDeclarations = async () => {
    const target = currentConnection();
    const current = inventory.getDeclarations();
    if (!target || !current) return;
    await target.host.setDeclarations(current);
    logger.info(
      undefined,
      `declarations pushed gen=${target.gen} extensions=${current.plugins.length}`,
    );
  };

  const refreshStatic = (reason: string, options: { installed?: boolean } = {}) =>
    enqueueStatic("refresh extension static table", async () => {
      await inventory.readStaticTable(reason, options);
      await pushDeclarations();
    });

  hostManager = createHostConnectionManager({
    logger,
    handlers,
    grantFacts,
    contributions,
    hostStatus,
    logs,
    logRequests,
    isDisposed: () => disposed,
    onBeforeDetach() {
      views.detach();
      sessions.abortAll();
      reads.detach();
    },
    onAttached(gen, host) {
      views.attach(gen, host);
    },
    pushDeclarations,
    enqueueStatic,
  });

  const { service, grantsService, viewsService } = createWindowHostRpcServices({
    logger,
    inventoryWorkspacePath: deps.inventoryWorkspacePath,
    pluginManagement: deps.pluginManagement,
    grants,
    audit,
    inventory,
    workbench,
    env,
    views,
    drafts,
    grantRequests,
    notifications,
    provideMentionItems,
    postToMain: deps.postToMain,
    getConnection: () => {
      const conn = currentConnection();
      return conn ? { gen: conn.gen, host: conn.host } : null;
    },
    getStatus: () => hostManager!.getStatus(),
    getSnapshot: () => hostManager!.getSnapshot(),
    isDisposed: () => disposed,
    onContributions: contributions.event,
    onHostStatus: hostStatus.event,
    onLogs: logs.event,
    logRequests,
    enqueueStatic,
    refreshStatic,
    pushDeclarations,
  });

  return {
    service,
    viewsService,
    grantsService,
    announceReady() {
      void refreshStatic("startup");
      deps.postToMain({ type: "extension-host/window-ready" });
    },
    receiveControl(message, port) {
      hostManager?.receiveControl(message, port);
    },
    refreshInventory(change) {
      if (change?.action === "uninstall" && change.pluginId) {
        void inventory.revokeGrants(change.pluginId, "uninstall").catch((error: unknown) => {
          logger.warn(undefined, "remove extension grants on uninstall failed", {
            code: (error as { code?: unknown } | null)?.code,
          });
        });
      }
      const clearHold =
        change?.pluginId &&
        (change.action === "uninstall" ||
          (change.action === "enable" && change.scope !== "workspace"))
          ? change.pluginId
          : null;
      if (clearHold) {
        void enqueueStatic("clear extension activation hold", async () => {
          if (await grants.clearActivation(clearHold))
            logger.info(undefined, `extension activation hold cleared plugin=${clearHold}`);
        });
      }
      void refreshStatic("plugins changed", { installed: change?.action === "install" });
      if (
        change?.pluginId &&
        (change.action === "configure" || change.action === "reset_config") &&
        change.scope !== "workspace"
      ) {
        settings.notifyChanged(change.pluginId);
      }
    },
    dispose() {
      disposed = true;
      hostManager?.detach("window host disposed");
      views.dispose();
      contextPump.dispose();
      generationPump.dispose();
      workbench.dispose();
      env.dispose();
      settings.dispose();
      reads.dispose();
      grantsSubscription.dispose();
      grantFactsChanged.dispose();
      grants.dispose();
      drafts.dispose();
      grantRequests.dispose();
      notifications.dispose();
      contributions.dispose();
      hostStatus.dispose();
      for (const request of logRequests.values()) {
        request.reject(new Error("extensions service disposed"));
      }
      logRequests.clear();
      logs.dispose();
    },
  };
}
