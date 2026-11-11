import type { CommandEnvelope } from "@tcode/shared/tcode-protocol-v4";
import type { V4SessionRecordView } from "./types.js";

/**
 * 把命令信封附带的会话上下文写入会话记录。
 *
 * `context.projectName` 由 Host 在发送每条会话命令时按会话当前所属项目填写，因此以最近一条命令为准：
 * 没有项目名就清除旧值，会话被移出项目后下一条命令即不再带项目名。记录上的值只服务模型请求归属头，
 * 不参与任何会话功能判断。
 */
export function applyCommandContextToRecord(
  record: Pick<V4SessionRecordView, "projectName">,
  context: CommandEnvelope["context"],
): void {
  const projectName = context?.projectName;
  if (projectName) {
    record.projectName = projectName;
  } else {
    delete record.projectName;
  }
}
