import { createHash } from "node:crypto";

/** 同一工作区的同一创建命令固定同一 ID，供 Host 预留与 CLI 原生准入交叉核对。 */
export function deriveSessionCreationId(
  workspaceKey: string,
  clientId: string,
  commandId: string,
): string {
  return `session_${createHash("sha256")
    .update(JSON.stringify([workspaceKey, clientId, commandId]))
    .digest("hex")
    .slice(0, 32)}`;
}
