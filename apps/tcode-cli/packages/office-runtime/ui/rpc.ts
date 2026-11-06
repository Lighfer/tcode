import { FILE_CHUNK_BYTES, type DocKind } from "#office/contract.ts";
import { getHost } from "#ui/host.ts";

/** A failed server tool call; `code` is the server's OfficeErrorCode when it sent one. */
export class CallError extends Error {
  constructor(
    message: string,
    readonly code?: string,
  ) {
    super(message);
    this.name = "CallError";
  }
}

/** 等待当前宿主就绪并调用原MCP工具；signal取消沿SDK释放同一请求，服务错误仍向上抛出。 */
export async function call<T>(
  name: string,
  args: Record<string, unknown> = {},
  options?: { signal?: AbortSignal },
): Promise<T> {
  const host = getHost();
  options?.signal?.throwIfAborted();
  await host.ready();
  options?.signal?.throwIfAborted();
  const result = await host.app.callServerTool({ name, arguments: args }, options);
  const structured = result.structuredContent as Record<string, unknown> | undefined;
  const error = structured?.error as { message?: string; code?: string } | undefined;
  if (result.isError || error) {
    const text = (result.content?.[0] as { text?: string } | undefined)?.text;
    throw new CallError(error?.message ?? text ?? `${name} failed`, error?.code);
  }
  return structured as T;
}

export interface WorkspaceFile {
  path: string;
  kind: DocKind;
  bytes: number;
  mtimeMs?: number;
}

let listing: Promise<WorkspaceFile[]> | undefined;
/** Workspace documents, newest first. Cached for the page's lifetime unless `fresh`. */
export function listDocuments(fresh = false): Promise<WorkspaceFile[]> {
  if (fresh || !listing)
    listing = call<{ documents: WorkspaceFile[] }>("list_documents").then(
      (result) => [...result.documents].sort((a, b) => (b.mtimeMs ?? 0) - (a.mtimeMs ?? 0)),
      (error) => {
        listing = undefined;
        throw error;
      },
    );
  return listing;
}

export const baseName = (path: string) => path.slice(path.lastIndexOf("/") + 1);
export const dirName = (path: string) => {
  const slash = path.lastIndexOf("/");
  return slash > 0 ? path.slice(0, slash) : "";
};

/** 通过系统选择器授权的 File 分块导入，桌面与 Web 都不需要暴露本机绝对路径。 */
export async function importSelectedFile(
  file: File,
  options?: { signal?: AbortSignal },
): Promise<string> {
  const signal = options?.signal;
  signal?.throwIfAborted();
  const { id } = await call<{ id: string }>(
    "begin_file_import",
    {
      name: file.name,
      size: file.size,
    },
    options,
  );
  try {
    for (let offset = 0; offset < file.size; offset += FILE_CHUNK_BYTES) {
      signal?.throwIfAborted();
      const data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        const stop = () => reader.abort();
        const cleanup = () => signal?.removeEventListener("abort", stop);
        reader.onabort = () => {
          cleanup();
          reject(signal?.reason ?? new DOMException("Aborted", "AbortError"));
        };
        reader.onload = () => {
          cleanup();
          resolve(String(reader.result).split(",")[1]!);
        };
        reader.onerror = () => {
          cleanup();
          reject(reader.error);
        };
        signal?.addEventListener("abort", stop, { once: true });
        reader.readAsDataURL(file.slice(offset, offset + FILE_CHUNK_BYTES));
      });
      signal?.throwIfAborted();
      await call("write_file_import", { id, offset, data }, options);
    }
    signal?.throwIfAborted();
    const result = await call<{ path: string }>("finish_file_import", { id }, options);
    signal?.throwIfAborted();
    return result.path;
  } catch (error) {
    // 隐藏后不能为清理再创建一条审批；未完成文件由原服务端idle sweep收尾。
    if (!signal?.aborted) await call("cancel_file_import", { id }, options).catch(() => undefined);
    throw error;
  }
}
