import { randomUUID } from "node:crypto";
import type { Event } from "@tcode/rpc";
import {
  decideExtensionActivationInputSchema,
  describeExtensionEnableInputSchema,
  executeCommandInputSchema,
  extensionEnvSchema,
  extensionViewInputSchema,
  getExtensionLogsInputSchema,
  getExtensionRecentActionsInputSchema,
  grantExtensionInputSchema,
  notificationsShowResultSchema,
  provideMentionItemsInputSchema,
  resolvePluginManifest,
  resolvedScopeSchema,
  revokeExtensionInputSchema,
  setExtensionNotificationsInputSchema,
  viewRequestInputSchema,
  workbenchReportSchema,
  type ExtensionGrantsSnapshot,
  type ExtensionHostStatus,
  type ExtensionLogEntry,
  type ExtensionLogsSnapshot,
  type ExtensionStaticTable,
  type ExtensionWindowToMainMessage,
  type IExtensionHostChannel,
  type MentionItemsResult,
  type ProvideMentionItemsInput,
} from "@tcode/shared/extension-host";
import type { IPluginManagementService } from "#src/plugins/pluginManagement.js";
import type { ServiceLogger } from "#src/logger/serviceLogger.js";
import type { AuditLog } from "#src/extensions/auditLog.js";
import type { EnvState } from "#src/extensions/envState.js";
import type { GrantRequestRelay } from "#src/extensions/grantRequestRelay.js";
import type { GrantsStore } from "#src/extensions/grantsStore.js";
import { readPluginManifest } from "#src/extensions/manifestReader.js";
import type { NotificationRelay } from "#src/extensions/notificationRelay.js";
import type { ExtensionDraftRelay } from "#src/extensions/draftRelay.js";
import type { ExtensionViewRelay } from "#src/extensions/viewRelay.js";
import type { WorkbenchState } from "#src/extensions/workbenchState.js";
import type {
  ExtensionsContributionsMessage,
  IExtensionsService,
} from "#src/extensions/contract.js";
import type { IExtensionGrantsService } from "#src/extensions/grants/contract.js";
import type { IExtensionViewsService } from "#src/extensions/views/contract.js";
import type { createStaticInventory } from "#src/extensions/windowHostInventory.js";

export interface WindowHostRpcDeps {
  logger: Pick<ServiceLogger, "info">;
  inventoryWorkspacePath: string;
  pluginManagement: Pick<IPluginManagementService, "listPlugins">;
  grants: GrantsStore;
  audit: AuditLog;
  inventory: ReturnType<typeof createStaticInventory>;
  workbench: WorkbenchState;
  env: EnvState;
  views: ExtensionViewRelay;
  drafts: ExtensionDraftRelay;
  grantRequests: GrantRequestRelay;
  notifications: NotificationRelay;
  provideMentionItems: (input: ProvideMentionItemsInput) => Promise<MentionItemsResult>;
  postToMain(message: ExtensionWindowToMainMessage): void;
  getConnection(): { gen: number; host: IExtensionHostChannel } | null;
  getStatus(): ExtensionHostStatus;
  getSnapshot(): import("@tcode/shared/extension-host").ContributionSnapshot | null;
  isDisposed(): boolean;
  onContributions: Event<ExtensionsContributionsMessage>;
  onHostStatus: Event<ExtensionHostStatus>;
  onLogs: Event<ExtensionLogEntry[]>;
  logRequests: Map<
    string,
    { resolve(snapshot: ExtensionLogsSnapshot): void; reject(error: Error): void }
  >;
  enqueueStatic(label: string, task: () => Promise<void>): Promise<void>;
  refreshStatic(reason: string): Promise<void>;
  pushDeclarations(): Promise<void>;
}

export function createWindowHostRpcServices(deps: WindowHostRpcDeps): {
  service: IExtensionsService;
  grantsService: IExtensionGrantsService;
  viewsService: IExtensionViewsService;
} {
  const { logger, grants, audit, inventory } = deps;

  const service: IExtensionsService = {
    onDynamicContributions: () =>
      ((listener: (message: ExtensionsContributionsMessage) => void) => {
        listener({ kind: "static", table: inventory.getTable() satisfies ExtensionStaticTable });
        listener(deps.getSnapshot() ?? { kind: "detached" });
        return deps.onContributions(listener);
      }) satisfies Event<ExtensionsContributionsMessage>,
    onDynamicHostStatus: () =>
      ((listener: (next: ExtensionHostStatus) => void) => {
        listener(deps.getStatus());
        return deps.onHostStatus(listener);
      }) satisfies Event<ExtensionHostStatus>,
    async executeCommand(input) {
      const parsed = executeCommandInputSchema.parse(input);
      const target = deps.getConnection();
      if (!target) throw new Error("extension host is not connected");
      await target.host.executeCommand(parsed);
    },
    provideMentionItems: (input) =>
      deps.provideMentionItems(provideMentionItemsInputSchema.parse(input)),
    async reload() {
      logger.info(undefined, "reload extensions requested");
      deps.postToMain({ type: "extension-host/reload" });
      void deps.refreshStatic("reload");
    },
    async reportWorkbench(report) {
      const parsed = workbenchReportSchema.parse(report);
      deps.workbench.report(parsed);
      logger.info(
        undefined,
        `workbench report sessions=${parsed.sessions.length} drafts=${parsed.sessions.filter((session) => session.isDraft).length}`,
      );
    },
    async reportEnv(next) {
      const parsed = extensionEnvSchema.parse(next);
      logger.info(undefined, `env report locale=${parsed.locale}`);
      deps.env.report(parsed);
    },
    getLogs(input) {
      const parsed = getExtensionLogsInputSchema.parse(input ?? {});
      if (deps.isDisposed()) return Promise.reject(new Error("extensions service disposed"));
      const requestId = randomUUID();
      return new Promise<ExtensionLogsSnapshot>((resolve, reject) => {
        deps.logRequests.set(requestId, { resolve, reject });
        try {
          deps.postToMain({ type: "extension-host/logs-request", requestId, ...parsed });
        } catch (error) {
          deps.logRequests.delete(requestId);
          reject(error instanceof Error ? error : new Error(String(error)));
        }
      });
    },
    onDynamicLogs: () => deps.onLogs,
  };

  const grantsService: IExtensionGrantsService = {
    onDynamicGrants: () =>
      ((listener: (snapshot: ExtensionGrantsSnapshot) => void) => {
        listener(grants.snapshot());
        return grants.onDidChange(listener);
      }) satisfies Event<ExtensionGrantsSnapshot>,
    async grant(input) {
      const parsed = grantExtensionInputSchema.parse(input);
      const granted = await grants.grant(parsed.pluginId, parsed.grants, (tiers) =>
        inventory.auditGrantChange(parsed.pluginId, "grants.grant", tiers),
      );
      logger.info(
        undefined,
        `extension grants granted plugin=${parsed.pluginId} tiers=${granted.join(",")}`,
      );
    },
    async revoke(input) {
      await inventory.revokeGrants(revokeExtensionInputSchema.parse(input).pluginId, "user");
    },
    async describeEnable(input) {
      const { pluginId } = describeExtensionEnableInputSchema.parse(input);
      const holders = grants.holders(pluginId);
      if (holders.length === 0) return { confirm: false, holders: [] };
      const result = await deps.pluginManagement.listPlugins({
        workspacePath: deps.inventoryWorkspacePath,
        configScope: "user",
      });
      const plugin = result.plugins.find((candidate) => candidate.id === pluginId);
      if (!plugin || plugin.packageStatus === "missing") return { confirm: false, holders };
      const { entry } = resolvePluginManifest(
        { pluginId, name: plugin.name, rootPath: plugin.rootPath },
        await readPluginManifest(plugin.rootPath),
      );
      const hasCode = entry.extension?.state === "ok" && Boolean(entry.extension.main);
      return { confirm: hasCode, holders };
    },
    async getRecentActions(input) {
      const parsed = getExtensionRecentActionsInputSchema.parse(input);
      return { entries: await audit.recent(parsed.pluginId, parsed.limit) };
    },
    async decideActivation(input) {
      const { pluginId, allow } = decideExtensionActivationInputSchema.parse(input);
      await deps.enqueueStatic("decide extension activation", async () => {
        if (!(await grants.decideActivation(pluginId, allow)))
          throw new Error("the extension is not waiting for activation");
        logger.info(
          undefined,
          `extension activation ${allow ? "allowed" : "declined"} plugin=${pluginId}`,
        );
        inventory.publishStatic(allow ? "activation allowed" : "activation declined");
        await deps.pushDeclarations();
      });
    },
    async setNotificationsEnabled(input) {
      const { pluginId, enabled } = setExtensionNotificationsInputSchema.parse(input);
      const changed = await grants.setNotificationsEnabled(pluginId, enabled, async () => {
        await audit.append({
          gen: deps.getConnection()?.gen ?? null,
          pluginId,
          capability: enabled ? "grants.notifications.on" : "grants.notifications.off",
          grant: "notifications",
          outcome: "ok",
        });
      });
      if (changed) {
        logger.info(
          undefined,
          `extension notifications ${enabled ? "on" : "off"} plugin=${pluginId}`,
        );
      }
    },
    onDynamicGrantRequests: () => deps.grantRequests.onRequests,
    async ackGrantRequest(ack) {
      deps.grantRequests.ack(ack);
    },
  };

  const viewsService: IExtensionViewsService = {
    prepareView: (input) =>
      deps.views.prepareView({
        ...input,
        scope: resolvedScopeSchema.parse(input.scope),
        ...(input.input ? { input: extensionViewInputSchema.parse(input.input) } : {}),
      }),
    viewRequest: (input) => deps.views.viewRequest(viewRequestInputSchema.parse(input)),
    closeView: (input) => deps.views.closeView(input.instanceId),
    onDynamicViewNotifications: (input) => deps.views.onViewNotifications(input.instanceId),
    onDynamicViewOpenRequests: () => deps.views.onOpenRequests,
    async ackViewOpen(ack) {
      deps.views.ackOpen(ack);
    },
    onDynamicDraftRequests: () => deps.drafts.onRequests,
    async ackDraftRequest(ack) {
      deps.drafts.ack(ack);
    },
    onDynamicNotificationRequests: () => deps.notifications.onRequests,
    async ackNotificationRequest(ack) {
      deps.notifications.ack({
        requestId: ack.requestId,
        result: notificationsShowResultSchema.parse(ack.result),
      });
    },
  };

  return { service, grantsService, viewsService };
}
