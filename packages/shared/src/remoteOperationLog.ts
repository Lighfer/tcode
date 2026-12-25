import { z } from "zod";
import {
  REMOTE_CONNECTION_ERROR_CODES,
  REMOTE_DEPLOY_PHASES,
  type RemoteConnectionErrorCode,
  type RemoteDeployPhase,
} from "./errors.js";

/** 结构化操作日志阶段；ready 表示连接/升级完成后的就绪日志。 */
export const REMOTE_OPERATION_PHASES = [...REMOTE_DEPLOY_PHASES, "ready"] as const;
export type RemoteOperationPhase = (typeof REMOTE_OPERATION_PHASES)[number];

export function isRemoteOperationPhase(value: unknown): value is RemoteOperationPhase {
  return typeof value === "string" && REMOTE_OPERATION_PHASES.some((phase) => phase === value);
}

export const REMOTE_OPERATION_STATUSES = ["running", "succeeded", "failed", "canceled"] as const;
export type RemoteOperationStatus = (typeof REMOTE_OPERATION_STATUSES)[number];

export const remoteOperationLogEntrySchema = z
  .object({
    timestamp: z.number().int().nonnegative(),
    phase: z.enum(REMOTE_OPERATION_PHASES),
    level: z.enum(["info", "warn", "error"]),
    message: z.string().min(1),
  })
  .strict();

export const remoteConnectionOperationSchema = z
  .object({
    operationId: z.string().min(1),
    targetKind: z.enum(["ssh", "wsl", "docker"]),
    status: z.enum(REMOTE_OPERATION_STATUSES),
    phase: z.enum(REMOTE_DEPLOY_PHASES).optional(),
    errorCode: z.enum(REMOTE_CONNECTION_ERROR_CODES).optional(),
    errorMessage: z.string().min(1).optional(),
    startedAt: z.number().int().nonnegative(),
    finishedAt: z.number().int().nonnegative().optional(),
    logs: z.array(remoteOperationLogEntrySchema).max(100),
  })
  .strict();

export type RemoteOperationLogEntry = z.infer<typeof remoteOperationLogEntrySchema>;
export type RemoteConnectionOperation = z.infer<typeof remoteConnectionOperationSchema>;

export const persistedRemoteConnectionOperationsSchema = z
  .object({
    version: z.literal(1),
    entries: z
      .array(
        z
          .object({
            key: z.string().regex(/^[a-f0-9]{64}$/u),
            operation: remoteConnectionOperationSchema,
          })
          .strict(),
      )
      .max(100),
  })
  .strict();

export type PersistedRemoteConnectionOperations = z.infer<
  typeof persistedRemoteConnectionOperationsSchema
>;

export type { RemoteConnectionErrorCode, RemoteDeployPhase };
