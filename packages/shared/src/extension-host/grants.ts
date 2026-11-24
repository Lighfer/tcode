import { z } from "zod";

// 权限档位与协议版本：档位是插件在清单里声明、用户授予的权限；能力表的每一行写它需要的档位。
// 按插件的授权用于归因与防误用，不是安全边界：所有扩展运行在同一进程。

export const EXTENSION_GRANTS = [
  "sessions.read",
  "sessions.write",
  "sessions.fullAccess",
  "notifications",
] as const;
export const extensionGrantSchema = z.enum(EXTENSION_GRANTS);
export type ExtensionGrant = z.infer<typeof extensionGrantSchema>;

/** 会话档位链，低到高：高档包含低档。 */
const SESSION_GRANT_CHAIN: readonly ExtensionGrant[] = [
  "sessions.read",
  "sessions.write",
  "sessions.fullAccess",
];

/** 会话档位：启用确认只看它们。 */
export function isSessionGrant(grant: ExtensionGrant): boolean {
  return SESSION_GRANT_CHAIN.includes(grant);
}

/**
 * 会话档位含义的版本。grants.json 记录的 consentRevision 低于它时，
 * 声明覆盖 sessions.write 的插件回到待授权。
 */
export const EXTENSION_SESSION_CONSENT_REVISION = 2;

/**
 * 记录是不是在会话档位变宽以前同意的，要重新确认。只看覆盖 sessions.write 的声明。
 */
export function needsSessionReconsent(
  declared: readonly ExtensionGrant[],
  consentRevision: number | undefined,
): boolean {
  return (
    grantsCover(declared, "sessions.write") &&
    (consentRevision ?? 1) < EXTENSION_SESSION_CONSENT_REVISION
  );
}

/** 能力表一行需要的档位。 */
export type CapabilityGrant = "none" | ExtensionGrant;

/** held 是否覆盖 needed：相同，或会话档位链上 held 不低于 needed。 */
export function grantCovers(held: ExtensionGrant, needed: ExtensionGrant): boolean {
  if (held === needed) return true;
  const heldRank = SESSION_GRANT_CHAIN.indexOf(held);
  const neededRank = SESSION_GRANT_CHAIN.indexOf(needed);
  return heldRank >= 0 && neededRank >= 0 && heldRank > neededRank;
}

/** 一组档位是否覆盖 needed；none 恒为覆盖。 */
export function grantsCover(held: readonly ExtensionGrant[], needed: CapabilityGrant): boolean {
  return needed === "none" || held.some((grant) => grantCovers(grant, needed));
}

/** 每个档位是否都被 held 覆盖（用于判断插件更新后声明的权限是否变多）。 */
export function grantsCoverAll(
  held: readonly ExtensionGrant[],
  needed: readonly ExtensionGrant[],
): boolean {
  return needed.every((grant) => grantsCover(held, grant));
}

/** 去重并去掉被覆盖的档位，按 EXTENSION_GRANTS 的顺序返回最小集合。 */
export function normalizeGrants(grants: readonly ExtensionGrant[]): ExtensionGrant[] {
  const unique = [...new Set(grants)];
  return EXTENSION_GRANTS.filter(
    (grant) =>
      unique.includes(grant) &&
      !unique.some((other) => other !== grant && grantCovers(other, grant)),
  );
}

/**
 * 插件可依赖的稳定协议版本。清单声明的版本对不上时对应能力报 incompatible；没有声明时按当前版本。
 */
export const EXTENSION_PROTOCOL_VERSIONS = { sessions: 1, rows: 4 } as const;
export type ExtensionProtocolName = keyof typeof EXTENSION_PROTOCOL_VERSIONS;
export const SESSIONS_PROJECTION_VERSION = EXTENSION_PROTOCOL_VERSIONS.sessions;

/** 清单 `extension.protocols`：插件按哪个版本读这些投影。 */
export const extensionProtocolsSchema = z.strictObject({
  sessions: z.number().int().positive().optional(),
  rows: z.number().int().positive().optional(),
});
export type ExtensionProtocols = z.infer<typeof extensionProtocolsSchema>;

/** 声明的协议版本是否与宿主一致；没有声明视为一致。 */
export function isProtocolCompatible(
  declared: ExtensionProtocols,
  name: ExtensionProtocolName,
): boolean {
  const version = declared[name];
  return version === undefined || version === EXTENSION_PROTOCOL_VERSIONS[name];
}

export const extensionGrantStatusSchema = z.enum(["granted", "needs-consent", "inactive"]);
export type ExtensionGrantStatus = z.infer<typeof extensionGrantStatusSchema>;

export const extensionGrantStateSchema = z.strictObject({
  pluginId: z.string().min(1),
  /** 插件显示名（静态表或记录里的最近一次）。 */
  name: z.string().min(1),
  /** 清单声明的档位（去掉被覆盖的）；inactive 时为空。 */
  declared: z.array(extensionGrantSchema),
  /** 当前生效的档位；needs-consent 与 inactive 时为空。 */
  granted: z.array(extensionGrantSchema),
  /** 记录里已授予的档位（inactive 时给授权界面显示与撤销用）。 */
  recorded: z.array(extensionGrantSchema),
  status: extensionGrantStatusSchema,
  consentedVersion: z.string().optional(),
  /** 用户确认授权的时间（毫秒）。 */
  consentedAt: z.number().int().nonnegative().optional(),
  /** 详情页「系统通知」开关（默认开）；只在通知档位生效时出现。 */
  notificationsEnabled: z.boolean().optional(),
});
export type ExtensionGrantState = z.infer<typeof extensionGrantStateSchema>;

/** 整份授权状态：rev 在一个 Window Host 内单调递增，接收方整份替换。 */
export const extensionGrantsSnapshotSchema = z.strictObject({
  rev: z.number().int().nonnegative(),
  plugins: z.array(extensionGrantStateSchema),
});
export type ExtensionGrantsSnapshot = z.infer<typeof extensionGrantsSnapshotSchema>;

export const grantExtensionInputSchema = z.strictObject({
  pluginId: z.string().min(1),
  grants: z.array(extensionGrantSchema).min(1),
});
export type GrantExtensionInput = z.infer<typeof grantExtensionInputSchema>;

export const revokeExtensionInputSchema = z.strictObject({ pluginId: z.string().min(1) });
export type RevokeExtensionInput = z.infer<typeof revokeExtensionInputSchema>;

/** 从插件商店安装后、激活前的确认状态。 */
export const extensionActivationHoldSchema = z.enum(["pending", "declined"]);
export type ExtensionActivationHold = z.infer<typeof extensionActivationHoldSchema>;

/** 用户对「需要确认」的决定：allow 为 true 时激活，false 时记为 declined。 */
export const decideExtensionActivationInputSchema = z.strictObject({
  pluginId: z.string().min(1),
  allow: z.boolean(),
});
export type DecideExtensionActivationInput = z.infer<typeof decideExtensionActivationInputSchema>;

export const setExtensionNotificationsInputSchema = z.strictObject({
  pluginId: z.string().min(1),
  enabled: z.boolean(),
});
export type SetExtensionNotificationsInput = z.infer<typeof setExtensionNotificationsInputSchema>;

export const describeExtensionEnableInputSchema = z.strictObject({ pluginId: z.string().min(1) });
export type DescribeExtensionEnableInput = z.infer<typeof describeExtensionEnableInputSchema>;

export const extensionEnableImpactSchema = z.strictObject({
  confirm: z.boolean(),
  holders: z.array(
    z.strictObject({
      pluginId: z.string().min(1),
      name: z.string().min(1),
      granted: z.array(extensionGrantSchema),
    }),
  ),
});
export type ExtensionEnableImpact = z.infer<typeof extensionEnableImpactSchema>;

/**
 * 审计日志的一行（`~/.tcode/v2/extensions/audit/<日期>.jsonl`）。
 * 写操作每次一行；授权与撤销也各记一行。不写提示词、标题、正文、路径、设置值、错误原文。
 */
export const extensionAuditEntrySchema = z.strictObject({
  v: z.literal(1),
  ts: z.number().int().nonnegative(),
  gen: z.number().int().nonnegative().nullable(),
  pluginId: z.string().min(1),
  capability: z.string().min(1),
  grant: z.union([extensionGrantSchema, z.literal("none")]).optional(),
  requestId: z.string().optional(),
  commandId: z.string().optional(),
  target: z
    .strictObject({
      sourceServerId: z.string().optional(),
      sessionId: z.string().optional(),
      projectId: z.string().optional(),
    })
    .optional(),
  outcome: z.enum(["ok", "error"]),
  errorCode: z.string().optional(),
  promptChars: z.number().int().nonnegative().optional(),
  durationMs: z.number().int().nonnegative().optional(),
  interactionKind: z.enum(["permission", "userInput"]).optional(),
  choice: z.string().max(40).optional(),
  mode: z.string().max(40).optional(),
});
export type ExtensionAuditEntry = z.infer<typeof extensionAuditEntrySchema>;

/** 审计文件保留天数。 */
export const EXTENSION_AUDIT_RETENTION_DAYS = 30;

export const getExtensionRecentActionsInputSchema = z.strictObject({
  pluginId: z.string().min(1),
  limit: z.number().int().min(1).max(50).optional(),
});
export type GetExtensionRecentActionsInput = z.infer<typeof getExtensionRecentActionsInputSchema>;
