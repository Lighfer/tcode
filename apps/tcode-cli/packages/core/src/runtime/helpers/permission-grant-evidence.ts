import { permissionFullAccessReceiptSchema } from "@tcode/contracts";

/** 旧历史记录不等于当前授权；模式恢复与live投影必须验证同一份证据。 */
export function currentPermissionGrant(input: {
  data: unknown;
  sessionId: string;
  projectID: string;
  mode: string;
  migratedAt?: number;
}) {
  const parsed = permissionFullAccessReceiptSchema.safeParse(input.data);
  if (
    !parsed.success ||
    input.mode !== "yolo" ||
    parsed.data.projectID !== input.projectID ||
    parsed.data.event.sessionId !== input.sessionId ||
    (input.migratedAt !== undefined && parsed.data.event.timestamp.getTime() < input.migratedAt)
  )
    return undefined;
  return parsed.data;
}
