import type { ITCodeAgentService } from "../tcode-agent/tcodeAgent.js";
import type { PublishTextConversationInput } from "./conversationShare.js";
export type ShareWorkflowReader = Pick<
  ITCodeAgentService,
  | "conversationWorkflowRunsV4"
  | "conversationWorkflowRunEventsV4"
  | "conversationWorkflowRunArtifactsV4"
  | "conversationWorkflowRunArtifactDataV4"
  | "conversationWorkflowRunArtifactReadV4"
>;
/** 产物字节只从所属会话的现有 RPC 读取；按服务预算逐块校验，不能按路径绕过产物所有者。 */
export async function readConversationShareWorkflowFile(options: {
  agent: ShareWorkflowReader;
  input: Pick<
    PublishTextConversationInput,
    "workspacePath" | "workspaceIdentity" | "remoteSessionId" | "sessionId"
  >;
  runId: string;
  artifactId: string;
  version: number;
  maxBytes: number;
}): Promise<Buffer> {
  const chunks: Uint8Array[] = [];
  let offset = 0;
  let total: number | undefined;
  for (;;) {
    const part = await options.agent.conversationWorkflowRunArtifactReadV4({
      ...options.input,
      runId: options.runId,
      artifactId: options.artifactId,
      version: options.version,
      offset,
      limit: 512 * 1024,
    });
    // RPC 只保证字符串类型；先限定本块长度并验证编码，防止无效 Base64 被 Buffer 静默截断。
    if (
      part.dataBase64.length > Math.ceil((512 * 1024) / 3) * 4 ||
      !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u.test(part.dataBase64)
    )
      throw new Error("工作流产物编码无效");
    const data = Buffer.from(part.dataBase64, "base64");
    if (part.totalBytes > options.maxBytes || offset + data.length > options.maxBytes)
      throw new RangeError("工作流产物超过分享大小上限");
    // 空文件是合法产物；只有首块总长度为零且已经结束时允许空块，其他空块不能前进游标。
    const emptyFile =
      offset === 0 && total === undefined && part.totalBytes === 0 && part.nextOffset === null;
    if (
      !Number.isSafeInteger(part.totalBytes) ||
      part.totalBytes < 0 ||
      (total !== undefined && part.totalBytes !== total) ||
      offset + data.length > part.totalBytes ||
      (!data.length && !emptyFile)
    )
      throw new Error("工作流产物字节或长度无效");
    total = part.totalBytes;
    chunks.push(data);
    offset += data.length;
    if (part.nextOffset === null) {
      if (offset !== total) throw new Error("工作流产物尚未读取完整");
      break;
    }
    if (part.nextOffset !== offset) throw new Error("工作流产物游标无效");
  }
  return Buffer.concat(chunks);
}
