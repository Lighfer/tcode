type ShareErrorStatus = 400 | 401 | 403 | 404 | 410 | 413;

export type ShareRejectionNextStep =
  | "deselect_turn"
  | "adjust_selection"
  | "check_file"
  | "confirm_disclosure"
  | "update_client"
  | "retry"
  | "none";

/** 业务拒绝的结构化坐标；字段省略表示不适用，不返回 null。 */
export interface ShareRejection {
  rule: string;
  path?: string;
  field?: string;
  row_index?: number;
  row_kind?: string;
  artifact_id?: string;
  product_turn_id?: string;
  actual?: number;
  limit?: number;
  next_step?: ShareRejectionNextStep;
  retryable?: boolean;
}

/** 分享接口的业务错误：code 沿用客户端已知的业务码，status 是对应的 HTTP 状态。 */
export class ShareError extends Error {
  readonly rejection?: ShareRejection;

  constructor(
    readonly code: number,
    readonly status: ShareErrorStatus,
    message: string,
    rejection?: ShareRejection,
  ) {
    super(message);
    this.name = "ShareError";
    this.rejection = rejection;
  }
}

export const shareErrors = {
  publishAuthRequired: () => new ShareError(3201, 401, "发布分享需要设备令牌"),
  invalidRequest: (detail: string, rejection?: ShareRejection) =>
    new ShareError(3203, 400, `请求格式非法: ${detail}`, rejection),
  invalidLink: () => new ShareError(3203, 403, "下载链接无效或已过期"),
  payloadMismatch: (detail: string, rejection?: ShareRejection) =>
    new ShareError(3204, 400, detail, rejection),
  invalidConversation: (detail: string, rejection?: ShareRejection) =>
    new ShareError(3205, 400, detail, rejection),
  disclosureRequired: () =>
    new ShareError(3206, 400, "缺少披露确认", {
      rule: "disclosure_required",
      next_step: "confirm_disclosure",
      retryable: false,
    }),
  artifactNotAllowed: (detail: string, rejection?: ShareRejection) =>
    new ShareError(3208, 400, detail, rejection),
  limitExceeded: (detail: string, rejection?: ShareRejection) =>
    new ShareError(3209, 413, detail, rejection),
  uploadIncomplete: (detail: string, rejection?: ShareRejection) =>
    new ShareError(3210, 400, detail, rejection),
  notFound: () => new ShareError(3211, 404, "分享不存在或无权访问"),
  expired: () => new ShareError(3212, 410, "分享已过期"),
  viewAuthRequired: () => new ShareError(3213, 401, "该分享为私有分享，只能在发布它的设备上访问"),
  importNotAllowed: () => new ShareError(3214, 403, "该分享不允许导入"),
  revoked: () => new ShareError(3218, 410, "分享已被发布者撤销"),
};
