import {
  resolvePluginManifest,
  type ExtensionDeclaration,
  type ExtensionDeclarations,
  type ExtensionStaticTable,
  type StaticPlugin,
} from "@tcode/shared/extension-host";
import type { IPluginManagementService } from "#src/plugins/pluginManagement.js";
import type { ServiceLogger } from "#src/logger/serviceLogger.js";
import type { AuditLog } from "#src/extensions/auditLog.js";
import type { GrantsStore } from "#src/extensions/grantsStore.js";
import { readPluginManifest } from "#src/extensions/manifestReader.js";
import type { SessionsBackend } from "#src/extensions/sessionsBackend.js";

export interface InventoryEntry {
  entry: StaticPlugin;
  declaration: ExtensionDeclaration | null;
}

export interface InventoryHostDeps {
  pluginManagement: Pick<IPluginManagementService, "listPlugins">;
  inventoryWorkspacePath: string;
  grants: GrantsStore;
  sessions: SessionsBackend;
  audit: AuditLog;
  currentGen(): number | null;
  logger: Pick<ServiceLogger, "info" | "warn">;
  isDisposed(): boolean;
  onStaticPublished(table: ExtensionStaticTable, declarations: ExtensionDeclarations): void;
}

export function createStaticInventory(deps: InventoryHostDeps) {
  let table: ExtensionStaticTable = { rev: 0, plugins: [] };
  let declarations: ExtensionDeclarations | null = null;
  let resolvedPlugins: InventoryEntry[] = [];

  const publishStatic = (reason: string) => {
    table = {
      rev: table.rev + 1,
      plugins: resolvedPlugins.map(({ entry }) => {
        const activation = deps.grants.activationHold(entry.pluginId);
        return activation ? { ...entry, activation } : entry;
      }),
    };
    declarations = {
      plugins: resolvedPlugins.flatMap(({ entry, declaration }) =>
        declaration && !deps.grants.activationHold(entry.pluginId) ? [declaration] : [],
      ),
    };
    deps.logger.info(
      undefined,
      `static table rev=${table.rev} plugins=${table.plugins.length} extensions=${declarations.plugins.length} held=${table.plugins.filter((plugin) => plugin.activation).length} items=${table.plugins.reduce((count, plugin) => count + plugin.slotItems.length, 0)} (${reason})`,
    );
    deps.onStaticPublished(table, declarations);
  };

  const holdNewlyInstalled = async (
    resolved: InventoryEntry[],
    previousIds: ReadonlySet<string>,
  ) => {
    for (const { entry } of resolved) {
      const extension = entry.extension;
      if (previousIds.has(entry.pluginId) || extension?.state !== "ok" || !extension.main) continue;
      if (deps.grants.activationHold(entry.pluginId)) continue;
      const holders = deps.grants.holders(entry.pluginId);
      if (holders.length === 0) continue;
      try {
        await deps.grants.holdActivation(entry.pluginId, entry.version);
        deps.logger.info(
          undefined,
          `extension activation held plugin=${entry.pluginId} holders=${holders.length} (installed while other extensions hold session grants)`,
        );
      } catch (error) {
        deps.logger.warn(undefined, `hold extension activation failed plugin=${entry.pluginId}`, {
          code: (error as { code?: unknown } | null)?.code,
        });
      }
    }
  };

  const readStaticTable = async (reason: string, options: { installed?: boolean } = {}) => {
    await deps.grants.ready;
    const result = await deps.pluginManagement.listPlugins({
      workspacePath: deps.inventoryWorkspacePath,
      configScope: "user",
    });
    const plugins = result.plugins.filter(
      (plugin) =>
        plugin.enabled &&
        plugin.enabledSource !== "workspace" &&
        plugin.packageStatus !== "missing",
    );
    const resolved = await Promise.all(
      plugins.map(async (plugin) =>
        resolvePluginManifest(
          {
            pluginId: plugin.id,
            name: plugin.name,
            ...(plugin.version ? { version: plugin.version } : {}),
            rootPath: plugin.rootPath,
            ...(plugin.dataPath ? { dataPath: plugin.dataPath } : {}),
          },
          await readPluginManifest(plugin.rootPath),
        ),
      ),
    );
    if (deps.isDisposed()) return;
    const previousIds = new Set(table.plugins.map((plugin) => plugin.pluginId));
    for (const pluginId of deps.grants.reconcile({
      rev: table.rev,
      plugins: resolved.map(({ entry }) => entry),
    }))
      deps.sessions.abortPlugin(pluginId);
    if (options.installed) await holdNewlyInstalled(resolved, previousIds);
    if (deps.isDisposed()) return;
    resolvedPlugins = resolved;
    for (const { entry } of resolved) {
      const extension = entry.extension;
      if (extension && extension.state !== "ok") {
        deps.logger.warn(
          undefined,
          `extension ${extension.state} ${entry.pluginId}: ${extension.reason}${extension.state === "invalid" ? ` (${extension.path})` : ""}`,
        );
      }
      for (const problem of entry.problems) {
        deps.logger.warn(
          undefined,
          `manifest item unusable ${entry.pluginId} ${problem.path}: ${problem.reason}`,
        );
      }
      for (const ignored of entry.ignored) {
        deps.logger.info(
          undefined,
          `manifest ignored ${entry.pluginId} ${ignored.path}: ${ignored.reason}`,
        );
      }
    }
    publishStatic(reason);
  };

  const auditGrantChange = (
    pluginId: string,
    capability: "grants.grant" | "grants.revoke",
    tiers: readonly string[],
  ) =>
    deps.audit.append({
      gen: deps.currentGen(),
      pluginId,
      capability,
      ...(tiers.includes("sessions.fullAccess")
        ? { grant: "sessions.fullAccess" as const }
        : tiers.includes("sessions.write")
          ? { grant: "sessions.write" as const }
          : tiers.includes("sessions.read")
            ? { grant: "sessions.read" as const }
            : tiers.includes("notifications")
              ? { grant: "notifications" as const }
              : {}),
      outcome: "ok",
    });

  return {
    getTable: () => table,
    getDeclarations: () => declarations,
    publishStatic,
    readStaticTable,
    auditGrantChange,
    async revokeGrants(pluginId: string, reason: string) {
      const revoked = await deps.grants.revoke(pluginId, (tiers) =>
        auditGrantChange(pluginId, "grants.revoke", tiers),
      );
      deps.sessions.abortPlugin(pluginId);
      if (revoked.length === 0) return;
      deps.logger.info(
        undefined,
        `extension grants revoked plugin=${pluginId} tiers=${revoked.join(",")} (${reason})`,
      );
    },
  };
}
