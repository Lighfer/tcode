import {
  ReadInputSchema,
  isCoreError,
  isFileSystemPortError,
  type FileSystemPort,
  type FileSystemStatResult,
  type ReadTextOutput,
  type TraceContext,
} from "@tcode/contracts";
import type { ReadFileStateEntry, ReadFileStateMap } from "../types.js";
import {
  normalizeReadFileStateMtimeMs,
  requestedPathField,
  setReadFileStateEntry,
} from "../read-file-state.js";
import { resolveWorkspacePath } from "../path-policy.js";
import { inferImageMimeFromPath } from "./read-image.js";
import { inferVideoMimeFromPath } from "../../runtime/helpers/attachment-video.js";
import { isPdfPath } from "@tcode/contracts";
import { READ_OUTPUT_TOO_MANY_TOKENS_CODE, readTextFileForModel } from "./read-text.js";

interface ReadTextFileStateInput {
  output: ReadTextOutput;
  path: string;
  requestedPath?: string;
  stat: FileSystemStatResult;
  rangeReadRevision?: FileSystemStatResult["revision"];
  offset?: number;
  limit?: number;
}

export function updateReadFileState(state: ReadFileStateMap, input: ReadTextFileStateInput): void {
  setReadFileStateEntry(state, createReadTextFileStateEntry(input));
}

function createReadTextFileStateEntry(input: ReadTextFileStateInput): ReadFileStateEntry {
  const revision = input.stat.revision ?? input.rangeReadRevision;
  return {
    path: input.path,
    ...requestedPathField(input.requestedPath, input.path),
    content: input.output.content,
    offset: input.offset,
    limit: input.limit,
    // offset/limit 是 range view，不等价于 partial view。
    // partial view 只表示模型看到的内容被工具截断，Write/Edit 必须拒绝这种不完整视图。
    isPartialView: input.output.truncatedByTokenCap === true,
    readAt: new Date(),
    sourceTool: "Read",
    revisionId: revision?.id,
    mtimeMs: normalizeReadFileStateMtimeMs(revision?.mtimeMs ?? input.stat.mtimeMs),
    sizeBytes: input.stat.sizeBytes,
  };
}

/** compaction 补回文件时一次整文件读取的结果。 */
export type PostCompactFileRead =
  | {
      type: "text";
      output: ReadTextOutput;
      /** 这次读取对应的读取状态记录；由调用方在 compaction 持久化成功后写入。 */
      readFileStateEntry: ReadFileStateEntry;
    }
  /** 超过 Read 的文件大小或 token 上限，只能放引用提示。 */
  | { type: "too_large" }
  /** 不补回的路径：Read 预检不通过的二进制、设备文件，以及图片、视频、PDF。 */
  | { type: "skipped" };

/**
 * compaction 补回文件：按 Read 的整文件语义（不带 offset / limit）读取磁盘上的当前内容。
 * 不经过执行器，不写读取状态。权限由调用方判定；其余读取错误原样抛出。
 */
export async function readFileForCompactRestore(input: {
  abortSignal?: AbortSignal;
  filePath: string;
  fileSystemPort: FileSystemPort;
  trace?: TraceContext;
  workingDirectory: string;
  workspaceRoot: string;
}): Promise<PostCompactFileRead> {
  if (!ReadInputSchema.safeParse({ file_path: input.filePath }).success) return { type: "skipped" };
  const filePath = resolveWorkspacePath({
    inputPath: input.filePath,
    operation: "read",
    workingDirectory: input.workingDirectory,
    workspaceRoot: input.workspaceRoot,
  });
  if (inferImageMimeFromPath(filePath) || inferVideoMimeFromPath(filePath) || isPdfPath(filePath)) {
    return { type: "skipped" };
  }

  const { abortSignal, fileSystemPort, trace } = input;
  try {
    const stat = await fileSystemPort.stat({ path: filePath, trace }, { signal: abortSignal });
    let rangeReadRevision: FileSystemStatResult["revision"] | undefined;
    const output = await readTextFileForModel({
      abortSignal,
      filePath,
      fileSystemPort,
      onRead: (read) => {
        rangeReadRevision = read.revision;
      },
      trace,
    });
    return {
      type: "text",
      output,
      readFileStateEntry: createReadTextFileStateEntry({
        output,
        path: filePath,
        rangeReadRevision,
        stat,
      }),
    };
  } catch (error) {
    if (isFileSystemPortError(error) && error.code === "too_large") return { type: "too_large" };
    if (isCoreError(error) && error.context?.code === READ_OUTPUT_TOO_MANY_TOKENS_CODE) {
      return { type: "too_large" };
    }
    throw error;
  }
}
