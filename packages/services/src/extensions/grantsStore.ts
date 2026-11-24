import { readFile } from "node:fs/promises";
import { Emitter } from "@tcode/rpc";
import { atomicWritePrivateTextFile, backupCorruptFile } from "@tcode/shared/node";
import {
  EXTENSION_SESSION_CONSENT_REVISION,
  grantsCover,
  grantsCoverAll,
  isSessionGrant,
  needsSessionReconsent,
  normalizeGrants,
  type ExtensionGrant,
  type ExtensionGrantsSnapshot,
  type StaticPlugin,
} from "@tcode/shared/extension-host";
import { z } from "zod";
import {
  GRANTS_FILE_VERSION,
  computePluginGrantState,
  grantsFileSchema,
  okExtension,
  type ActivationRecord,
  type GrantRecord,
  type GrantsStore,
  type GrantsStoreDeps,
} from "#src/extensions/grantsStoreSchema.js";

export type { GrantsStore, GrantsStoreDeps };

// 授权记录唯一数据源：`~/.tcode/v2/extensions/grants.json`，与静态清单叠加计算生效权限。
export function createGrantsStore(deps: GrantsStoreDeps): GrantsStore {
  const now = deps.now ?? Date.now;
  const records = new Map<string, GrantRecord>();
  const activations = new Map<string, ActivationRecord>();
  const plugins = new Map<string, StaticPlugin>();
  const changes = new Emitter<ExtensionGrantsSnapshot>();
  let current: ExtensionGrantsSnapshot = { rev: 0, plugins: [] };
  let currentKey = "[]";
  let writeChain: Promise<void> = Promise.resolve();
  let disposed = false;

  const stateOf = (pluginId: string) =>
    computePluginGrantState(pluginId, plugins.get(pluginId), records.get(pluginId));

  const effective = (pluginId: string): ExtensionGrant[] => stateOf(pluginId)?.granted ?? [];

  const publish = () => {
    const ids = [...new Set([...plugins.keys(), ...records.keys()])].sort();
    const next = ids.flatMap((id) => {
      const state = stateOf(id);
      return state ? [state] : [];
    });
    const key = JSON.stringify(next);
    if (key === currentKey) return;
    currentKey = key;
    current = { rev: current.rev + 1, plugins: next };
    changes.fire(current);
  };

  const persist = () => {
    const content = JSON.stringify(
      {
        version: GRANTS_FILE_VERSION,
        plugins: Object.fromEntries(records),
        ...(activations.size > 0 ? { activations: Object.fromEntries(activations) } : {}),
      },
      null,
      2,
    );
    const run = writeChain.then(() => atomicWritePrivateTextFile(deps.filePath, `${content}\n`));
    writeChain = run.catch((error: unknown) => {
      deps.logger.warn(undefined, "write extension grants failed", {
        code: (error as { code?: unknown } | null)?.code,
      });
    });
    return run;
  };

  // 先持久化再写审计，最后发布 rev 递增事件，确保订阅者收到变更后能读到本次审计行。
  const commit = async (
    pluginId: string,
    previous: GrantRecord | undefined,
    tiers: ExtensionGrant[],
    afterCommit: ((tiers: ExtensionGrant[]) => Promise<void>) | undefined,
  ) => {
    try {
      await persist();
    } catch (error) {
      if (previous) records.set(pluginId, previous);
      else records.delete(pluginId);
      throw error;
    }
    await afterCommit?.(tiers);
    publish();
  };

  const ready = (async () => {
    let text: string;
    try {
      text = await readFile(deps.filePath, "utf8");
    } catch (error) {
      if ((error as { code?: unknown } | null)?.code !== "ENOENT") {
        deps.logger.warn(undefined, "read extension grants failed", {
          code: (error as { code?: unknown } | null)?.code,
        });
      }
      return;
    }
    let parsed: z.infer<typeof grantsFileSchema> | null = null;
    try {
      const result = grantsFileSchema.safeParse(JSON.parse(text));
      parsed = result.success ? result.data : null;
    } catch {
      parsed = null;
    }
    if (!parsed) {
      await backupCorruptFile(deps.filePath).catch(() => undefined);
      deps.logger.warn(undefined, "extension grants file is invalid; treating it as empty");
      return;
    }
    if (disposed) return;
    for (const [pluginId, record] of Object.entries(parsed.plugins)) records.set(pluginId, record);
    for (const [pluginId, record] of Object.entries(parsed.activations ?? {}))
      activations.set(pluginId, record);
    deps.logger.info(undefined, `extension grants loaded plugins=${records.size}`);
  })();

  return {
    ready,
    onDidChange: changes.event,
    snapshot: () => current,
    covers: (pluginId, grant) => grantsCover(effective(pluginId), grant),
    reconcile(table) {
      const before = new Map(
        [...plugins.keys(), ...records.keys()].map((id) => [id, effective(id)]),
      );
      plugins.clear();
      for (const plugin of table.plugins) plugins.set(plugin.pluginId, plugin);
      let changed = false;
      for (const [pluginId, record] of records) {
        const plugin = plugins.get(pluginId);
        const extension = okExtension(plugin);
        if (!extension) continue;
        const declared = extension.grants;
        if (declared.length === 0) {
          records.delete(pluginId);
          changed = true;
          deps.logger.info(
            undefined,
            `extension grants dropped plugin=${pluginId} (no longer declared)`,
          );
          continue;
        }
        if (!grantsCoverAll(record.grants, declared)) {
          deps.logger.info(
            undefined,
            `extension grants need consent plugin=${pluginId} (declared grew)`,
          );
          continue;
        }
        if (needsSessionReconsent(declared, record.consentRevision)) {
          deps.logger.info(
            undefined,
            `extension grants need consent plugin=${pluginId} (consent revision ${record.consentRevision ?? 1} < ${EXTENSION_SESSION_CONSENT_REVISION})`,
          );
        }
        const narrowed = normalizeGrants(record.grants).join(",") !== declared.join(",");
        const version = plugin?.version;
        const versionChanged = version !== undefined && version !== record.consentedVersion;
        if (!narrowed && !versionChanged) continue;
        records.set(pluginId, {
          ...record,
          grants: [...declared],
          ...(version !== undefined ? { consentedVersion: version } : {}),
        });
        changed = true;
        deps.logger.info(
          undefined,
          `extension grants ${narrowed ? "narrowed" : "kept"} plugin=${pluginId} tiers=${declared.join(",")}${versionChanged ? " (new version recorded)" : ""}`,
        );
      }
      if (changed) void persist().catch(() => undefined);
      publish();
      return [...before].flatMap(([pluginId, held]) => {
        const next = effective(pluginId);
        return held.some((grant) => !grantsCover(next, grant)) ? [pluginId] : [];
      });
    },
    async grant(pluginId, grants, afterCommit) {
      await ready;
      const plugin = plugins.get(pluginId);
      const declared = okExtension(plugin)?.grants ?? [];
      const requested = normalizeGrants(grants);
      if (declared.length === 0 || requested.join(",") !== declared.join(",")) {
        throw new Error("the grant request does not match the plugin manifest");
      }
      const previous = records.get(pluginId);
      records.set(pluginId, {
        grants: [...declared],
        ...(plugin?.version !== undefined ? { consentedVersion: plugin.version } : {}),
        consentedAt: now(),
        consentRevision: EXTENSION_SESSION_CONSENT_REVISION,
        ...(previous?.notificationsOff ? { notificationsOff: true as const } : {}),
      });
      await commit(pluginId, previous, [...declared], afterCommit);
      return [...declared];
    },
    async revoke(pluginId, afterCommit) {
      await ready;
      const record = records.get(pluginId);
      if (!record) return [];
      records.delete(pluginId);
      const revoked = normalizeGrants(record.grants);
      await commit(pluginId, record, revoked, afterCommit);
      return revoked;
    },
    async setNotificationsEnabled(pluginId, enabled, afterCommit) {
      await ready;
      const record = records.get(pluginId);
      if (!record || !grantsCover(effective(pluginId), "notifications")) {
        throw new Error("notifications are not granted to this plugin");
      }
      if (!record.notificationsOff === enabled) return false;
      const next: GrantRecord = { ...record };
      if (enabled) delete next.notificationsOff;
      else next.notificationsOff = true;
      records.set(pluginId, next);
      try {
        await persist();
      } catch (error) {
        records.set(pluginId, record);
        throw error;
      }
      await afterCommit?.();
      publish();
      return true;
    },
    holders(exclude) {
      return current.plugins.flatMap((state) => {
        const granted = state.granted.filter(isSessionGrant);
        return state.pluginId !== exclude && granted.length > 0
          ? [{ pluginId: state.pluginId, name: state.name, granted }]
          : [];
      });
    },
    activationHold: (pluginId) => activations.get(pluginId)?.state,
    async holdActivation(pluginId, version) {
      await ready;
      const previous = activations.get(pluginId);
      activations.set(pluginId, {
        state: "pending",
        ...(version !== undefined ? { version } : {}),
        at: now(),
      });
      try {
        await persist();
      } catch (error) {
        if (previous) activations.set(pluginId, previous);
        else activations.delete(pluginId);
        throw error;
      }
    },
    async decideActivation(pluginId, allow) {
      await ready;
      const previous = activations.get(pluginId);
      if (previous?.state !== "pending") return false;
      if (allow) activations.delete(pluginId);
      else activations.set(pluginId, { ...previous, state: "declined", at: now() });
      try {
        await persist();
      } catch (error) {
        activations.set(pluginId, previous);
        throw error;
      }
      return true;
    },
    async clearActivation(pluginId) {
      await ready;
      const previous = activations.get(pluginId);
      if (!previous) return false;
      activations.delete(pluginId);
      try {
        await persist();
      } catch (error) {
        activations.set(pluginId, previous);
        throw error;
      }
      return true;
    },
    dispose() {
      disposed = true;
      changes.dispose();
    },
  };
}
