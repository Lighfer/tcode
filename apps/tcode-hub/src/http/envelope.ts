/** 成功信封：与官方 /api/v1 接口保持同一形状，客户端按 code/success/data 解析。 */
export function okEnvelope<T>(data: T): { code: 0; success: true; msg: "ok"; data: T } {
  return { code: 0, success: true, msg: "ok", data };
}

export function errorEnvelope(
  code: number,
  msg: string,
): { code: number; success: false; msg: string } {
  return { code, success: false, msg };
}
