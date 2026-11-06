import { z } from "zod";

export const PROJECT_IDENTITY_UPGRADE_ENTRY = "runtime/project_identity_upgrade";
export const projectIdentityV2Schema = z.string().regex(/^proj_v2_[0-9a-f]{64}$/u);

/** 单次不可变维护事实；不保存有效权限或可变确认开关。 */
export const projectIdentityUpgradeSchema = z
  .object({
    version: z.literal(2),
    fromProjectID: z.string().min(1),
    projectID: z.string().min(1),
    legacyModeSource: z.literal("unverified"),
    migratedAt: z.number().int().nonnegative(),
    executionStateBoundary: z
      .object({
        id: z.string(),
        timeUpdated: z.number(),
        data: z.unknown(),
      })
      .nullable(),
  })
  .strict();

/** 原命令事件随同一执行状态快照原子保存，恢复时核绑定身份与实际mode。 */
export const executionModeCommandReceiptSchema = z
  .object({
    projectID: z.string().min(1),
    event: z
      .object({
        id: z.string().min(1),
        sessionId: z.string().min(1),
        type: z.literal("session_mode_changed"),
        timestamp: z.coerce.date(),
        payload: z
          .object({
            mode: z.enum(["build", "edit", "yolo", "guarded", "auto", "plan"]),
            planEnabled: z.boolean().optional(),
            source: z.literal("command"),
          })
          .passthrough(),
      })
      .passthrough(),
  })
  .strict();
