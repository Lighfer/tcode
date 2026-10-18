import { z } from "zod";
import { TERMINAL_ID_PATTERN } from "./terminals.js";

const MAX_DELETE_IDS = 200;
const MAX_OFFLINE_DAYS = 3650;

const deleteSchema = z
  .object({
    ids: z.array(z.string().regex(TERMINAL_ID_PATTERN)).min(1).max(MAX_DELETE_IDS),
    dryRun: z.boolean().default(false),
  })
  .strict();

const cleanupSchema = z
  .object({
    offlineDays: z.number().int().min(1).max(MAX_OFFLINE_DAYS),
    dryRun: z.boolean().default(false),
  })
  .strict();

/** 删除所选终端：1–200 个安装标识；`dryRun` 只统计将删除的数量。 */
export function parseTerminalDeleteInput(value: unknown) {
  return deleteSchema.parse(value);
}

/** 清理长期离线终端：整数天数 1–3650；`dryRun` 只统计将清理的数量。 */
export function parseTerminalCleanupInput(value: unknown) {
  return cleanupSchema.parse(value);
}
