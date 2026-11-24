import {
  extensionActivationHoldSchema,
  extensionGrantSchema,
  grantsCoverAll,
  needsSessionReconsent,
  normalizeGrants,
  type ExtensionActivationHold,
  type ExtensionGrant,
  type ExtensionGrantState,
  type ExtensionGrantsSnapshot,
  type ExtensionStaticTable,
  type StaticPlugin,
} from "@tcode/shared/extension-host";
import type { Event } from "@tcode/rpc";
import { z } from "zod";
import type { ServiceLogger } from "#src/logger/serviceLogger.js";

export const GRANTS_FILE_VERSION = 1;

export const grantRecordSchema = z.object({
  grants: z.array(extensionGrantSchema),
  consentedVersion: z.string().optional(),
  consentedAt: z.number().int().nonnegative(),
  consentRevision: z.number().int().positive().optional(),
  notificationsOff: z.literal(true).optional(),
});
export type GrantRecord = z.infer<typeof grantRecordSchema>;

export const activationRecordSchema = z.object({
  state: extensionActivationHoldSchema,
  version: z.string().optional(),
  at: z.number().int().nonnegative(),
});
export type ActivationRecord = z.infer<typeof activationRecordSchema>;

export const grantsFileSchema = z.object({
  version: z.literal(GRANTS_FILE_VERSION),
  plugins: z.record(z.string(), grantRecordSchema),
  activations: z.record(z.string(), activationRecordSchema).optional(),
});

export interface GrantsStoreDeps {
  filePath: string;
  logger: Pick<ServiceLogger, "info" | "warn">;
  now?: () => number;
}

export interface GrantsStore {
  readonly ready: Promise<void>;
  readonly onDidChange: Event<ExtensionGrantsSnapshot>;
  snapshot(): ExtensionGrantsSnapshot;
  covers(pluginId: string, grant: ExtensionGrant): boolean;
  reconcile(table: ExtensionStaticTable): string[];
  grant(
    pluginId: string,
    grants: readonly ExtensionGrant[],
    afterCommit?: (tiers: ExtensionGrant[]) => Promise<void>,
  ): Promise<ExtensionGrant[]>;
  revoke(
    pluginId: string,
    afterCommit?: (tiers: ExtensionGrant[]) => Promise<void>,
  ): Promise<ExtensionGrant[]>;
  setNotificationsEnabled(
    pluginId: string,
    enabled: boolean,
    afterCommit?: () => Promise<void>,
  ): Promise<boolean>;
  holders(exclude?: string): Array<{ pluginId: string; name: string; granted: ExtensionGrant[] }>;
  activationHold(pluginId: string): ExtensionActivationHold | undefined;
  holdActivation(pluginId: string, version: string | undefined): Promise<void>;
  decideActivation(pluginId: string, allow: boolean): Promise<boolean>;
  clearActivation(pluginId: string): Promise<boolean>;
  dispose(): void;
}

export function okExtension(plugin: StaticPlugin | undefined) {
  return plugin?.extension?.state === "ok" ? plugin.extension : null;
}

export function computePluginGrantState(
  pluginId: string,
  plugin: StaticPlugin | undefined,
  record: GrantRecord | undefined,
): ExtensionGrantState | null {
  const extension = okExtension(plugin);
  const declared = extension?.grants ?? [];
  if (!extension || declared.length === 0) {
    if (!record) return null;
    return {
      pluginId,
      name: plugin?.name ?? pluginId,
      declared: [],
      granted: [],
      recorded: normalizeGrants(record.grants),
      status: "inactive",
      ...(record.consentedVersion ? { consentedVersion: record.consentedVersion } : {}),
      consentedAt: record.consentedAt,
    };
  }
  const granted = Boolean(
    record &&
    grantsCoverAll(record.grants, declared) &&
    !needsSessionReconsent(declared, record.consentRevision),
  );
  return {
    pluginId,
    name: plugin!.name,
    declared: [...declared],
    granted: granted ? [...declared] : [],
    recorded: record ? normalizeGrants(record.grants) : [],
    status: granted ? "granted" : "needs-consent",
    ...(record?.consentedVersion ? { consentedVersion: record.consentedVersion } : {}),
    ...(record ? { consentedAt: record.consentedAt } : {}),
    ...(granted && declared.includes("notifications")
      ? { notificationsEnabled: !record?.notificationsOff }
      : {}),
  };
}
