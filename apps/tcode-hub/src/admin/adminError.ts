export type AdminErrorStatus = 400 | 401 | 403 | 404 | 409 | 413 | 422 | 429 | 502 | 503;

/** 管理接口的预期失败：由统一的错误处理器转成 code 等于 HTTP 状态码的错误信封。 */
export class AdminHttpError extends Error {
  constructor(
    readonly status: AdminErrorStatus,
    message: string,
  ) {
    super(message);
  }
}
