import type { SessionRequestIdentityPort } from "@tcode/core";
import type { TCodeProtocolSessionRecord } from "./server-types.js";

/**
 * 创建会话记录对应的模型请求归属端口：根会话 ID 固定，项目名每次从会话记录读取。
 *
 * 会话记录在 runtime 创建之后才建成（惰性绑定），项目名又会被后续命令信封更新，
 * 所以不能在创建 runtime 时固化。记录尚未绑定，或会话没有所属项目时，只返回会话 ID。
 *
 * 端口只供 Host 受信入口创建的会话使用；独立 CLI / TUI 没有会话记录，不注入该端口，
 * 其模型请求不带归属头。
 */
export function createSessionRequestIdentityPort(
  sessionId: string,
  getRecord: () => Pick<TCodeProtocolSessionRecord, "projectName"> | undefined,
): SessionRequestIdentityPort {
  return {
    resolve() {
      const projectName = getRecord()?.projectName;
      return projectName ? { sessionId, projectName } : { sessionId };
    },
  };
}
