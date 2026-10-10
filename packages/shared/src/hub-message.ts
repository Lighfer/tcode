import { z } from "zod";

/** Hub 消息是纯文本数据，不包含执行、任务或外部打开指令。 */
export interface HubMessageInboxEntry {
  readonly id: string;
  readonly endpointOrigin: string;
  readonly sequence: number;
  readonly title: string;
  readonly body: string;
  readonly createdAt: number;
  readonly expiresAt: number;
  readonly receivedAt: number;
  readonly presentedAt: number | null;
  readonly readAt: number | null;
}

const time = z.number().int().nonnegative().max(8_640_000_000_000_000);
export const hubMessageInboxEntrySchema = z
  .object({
    id: z.uuid(),
    endpointOrigin: z.url(),
    sequence: z.number().int().positive().safe(),
    title: z.string().min(1).max(120),
    body: z.string().min(1).max(4000),
    createdAt: time,
    expiresAt: time,
    receivedAt: time,
    presentedAt: time.nullable(),
    readAt: time.nullable(),
  })
  .strict();
