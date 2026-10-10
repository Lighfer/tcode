import { z } from "zod";
import { hubManagedReleaseSchema } from "../hub-managed-release.js";

const timestamp = z.number().int().nonnegative().max(8_640_000_000_000_000);
export const hubMessageSchema = z
  .object({
    id: z.uuid(),
    sequence: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    title: z
      .string()
      .min(1)
      .max(120)
      .refine((value) => !/\p{Cc}/u.test(value)),
    body: z
      .string()
      .min(1)
      .max(4000)
      .refine((value) => !/[\p{Cc}--[\n\r\t]]/v.test(value)),
    createdAt: timestamp,
    expiresAt: timestamp,
  })
  .strict()
  .refine((value) => value.expiresAt > value.createdAt);

export const hubModelVersionSchema = z
  .object({
    instanceId: z.uuid(),
    revision: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  })
  .strict();
export const hubControlReplySchema = z
  .object({
    modelVersion: hubModelVersionSchema,
    models: hubManagedReleaseSchema.nullable(),
    messages: z
      .array(hubMessageSchema)
      .max(100)
      .refine((items) => new Set(items.map((item) => item.id)).size === items.length),
    terminalId: z.uuid(),
    serverTime: timestamp,
  })
  .strict()
  .refine(
    (value) =>
      !value.models ||
      (value.models.instanceId === value.modelVersion.instanceId &&
        value.models.revision === value.modelVersion.revision),
  );

export const hubControlEnvelopeSchema = z
  .object({
    code: z.literal(0),
    success: z.literal(true),
    msg: z.string().optional(),
    data: hubControlReplySchema,
  })
  .strict();
export type HubControlReply = z.infer<typeof hubControlReplySchema>;

export const hubInboxRecordSchema = hubMessageSchema.safeExtend({
  endpointOrigin: z.string(),
  receivedAt: timestamp,
  presentedAt: timestamp.nullable(),
  readAt: timestamp.nullable(),
  acknowledged: z.boolean(),
});
export const hubControlCacheSchema = z
  .object({
    schemaVersion: z.literal(1),
    modelCapabilities: z.enum(["image-count-limit-v1", "model-parameters-v1"]).optional(),
    endpointOrigin: z.string(),
    models: hubManagedReleaseSchema.nullable(),
    messages: z.array(hubInboxRecordSchema),
  })
  .strict();
export type HubControlCache = z.infer<typeof hubControlCacheSchema>;

/** 读取响应体同样受超时和大小约束，避免只给 HTTP 请求头阶段设置界限。 */
export async function readHubControlReply(
  response: Response,
  signal: AbortSignal,
): Promise<HubControlReply> {
  return hubControlEnvelopeSchema.parse(await readBoundedHubJson(response, signal)).data;
}

export async function readBoundedHubJson(
  response: Response,
  signal: AbortSignal,
): Promise<unknown> {
  if (
    !response.ok ||
    !response.body ||
    Number(response.headers.get("content-length")) > 2 * 1024 * 1024
  )
    throw new Error("Hub 控制响应不可用");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const part = await abortableHubOperation(reader.read(), signal);
      if (part.done) break;
      size += part.value.byteLength;
      if (size > 2 * 1024 * 1024) {
        await reader.cancel();
        throw new Error("Hub 控制响应超过限制");
      }
      chunks.push(part.value);
    }
  } catch (error) {
    void reader.cancel().catch(() => {});
    throw error;
  } finally {
    reader.releaseLock();
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
}

export function abortableHubOperation<T>(operation: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const aborted = () => {
      signal.removeEventListener("abort", aborted);
      reject(new Error("Hub 控制请求已取消"));
    };
    if (signal.aborted) {
      void operation.catch(() => {});
      aborted();
      return;
    }
    signal.addEventListener("abort", aborted, { once: true });
    operation.then(
      (value) => {
        signal.removeEventListener("abort", aborted);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener("abort", aborted);
        reject(error);
      },
    );
  });
}
