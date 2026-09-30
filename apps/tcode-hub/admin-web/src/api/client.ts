const API_BASE = "/admin/api";
/** 写操作的跨站防护头：Hub 对以 Cookie 为凭据的写请求要求携带它。 */
const CSRF_HEADER = "X-Hub-Admin";

export class ApiError extends Error {
  constructor(
    /** HTTP 状态码；0 表示请求没有到达 Hub。 */
    readonly status: number,
    message: string,
    readonly retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

interface Envelope<T> {
  success?: boolean;
  msg?: unknown;
  data?: T;
}

function parseEnvelope<T>(bodyText: string): Envelope<T> | undefined {
  if (!bodyText) return undefined;
  try {
    const parsed: unknown = JSON.parse(bodyText);
    return typeof parsed === "object" && parsed !== null ? (parsed as Envelope<T>) : undefined;
  } catch {
    return undefined;
  }
}

/** 把 Hub 的统一信封还原为数据；失败时按状态码与 msg 抛出 `ApiError`。 */
export function interpretResponse<T>(
  status: number,
  bodyText: string,
  retryAfter: string | null,
): T {
  const envelope = parseEnvelope<T>(bodyText);
  if (status >= 200 && status < 300 && envelope?.success === true) return envelope.data as T;
  const message =
    typeof envelope?.msg === "string" && envelope.msg
      ? envelope.msg
      : bodyText.trim().slice(0, 200) || `HTTP ${status}`;
  const retryAfterSeconds = retryAfter === null ? Number.NaN : Number(retryAfter);
  throw new ApiError(
    status,
    message,
    Number.isFinite(retryAfterSeconds) ? retryAfterSeconds : undefined,
  );
}

let unauthorizedListener: (() => void) | null = null;

/** 登录状态失效（非登录接口返回 401）时通知界面回到登录页。 */
export function setUnauthorizedListener(listener: (() => void) | null): void {
  unauthorizedListener = listener;
}

/** 登录接口自身的 401 表示令牌错误，由登录页处理，不触发全局的回到登录页。 */
function notifyIfUnauthorized(path: string, error: unknown): void {
  if (error instanceof ApiError && error.status === 401 && path !== "/session") {
    unauthorizedListener?.();
  }
}

interface RequestOptions {
  json?: unknown;
  text?: string;
}

export async function request<T>(
  method: string,
  path: string,
  options: RequestOptions = {},
): Promise<T> {
  const headers: Record<string, string> = { [CSRF_HEADER]: "1" };
  let body: string | undefined;
  if (options.json !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(options.json);
  } else if (options.text !== undefined) {
    headers["Content-Type"] = "application/json";
    body = options.text;
  }
  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, { method, headers, body, cache: "no-store" });
  } catch {
    throw new ApiError(0, "network");
  }
  try {
    return interpretResponse<T>(
      response.status,
      await response.text(),
      response.headers.get("retry-after"),
    );
  } catch (error) {
    notifyIfUnauthorized(path, error);
    throw error;
  }
}

/**
 * 以原始字节上传文件。fetch 无法报告上传进度，因此改用 XMLHttpRequest；
 * 传入 Blob 时浏览器会带上 Content-Length，Hub 可在读取请求体前就拒绝超限文件。
 */
export function upload<T>(
  method: "POST" | "PUT",
  path: string,
  file: Blob,
  onProgress: (fraction: number) => void,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(method, `${API_BASE}${path}`);
    xhr.setRequestHeader(CSRF_HEADER, "1");
    xhr.setRequestHeader("Content-Type", file.type || "application/octet-stream");
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(event.loaded / event.total);
    };
    xhr.onerror = () => reject(new ApiError(0, "network"));
    xhr.onabort = () => reject(new ApiError(0, "aborted"));
    xhr.onload = () => {
      try {
        resolve(
          interpretResponse<T>(xhr.status, xhr.responseText, xhr.getResponseHeader("retry-after")),
        );
      } catch (error) {
        notifyIfUnauthorized(path, error);
        reject(error);
      }
    };
    xhr.send(file);
  });
}
