import { z } from "zod";

/** 会话任务角色，独立于操作批准 mode 与计划开关。 */
export const workModeSchema = z.enum(["coding", "office"]);
export type WorkMode = z.infer<typeof workModeSchema>;
