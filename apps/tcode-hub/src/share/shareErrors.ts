type ShareErrorStatus = 400 | 401 | 403 | 404 | 410 | 413;

/** 分享接口的业务错误：code 沿用客户端已知的业务码，status 是对应的 HTTP 状态。 */
export class ShareError extends Error {
  constructor(
    readonly code: number,
    readonly status: ShareErrorStatus,
    message: string,
  ) {
    super(message);
    this.name = "ShareError";
  }
}

export const shareErrors = {
  publishAuthRequired: () => new ShareError(3201, 401, "发布分享需要设备令牌"),
  invalidRequest: (detail: string) => new ShareError(3203, 400, `请求格式非法: ${detail}`),
  invalidLink: () => new ShareError(3203, 403, "下载链接无效或已过期"),
  payloadMismatch: (detail: string) => new ShareError(3204, 400, detail),
  invalidConversation: (detail: string) => new ShareError(3205, 400, detail),
  disclosureRequired: () => new ShareError(3206, 400, "缺少披露确认"),
  artifactNotAllowed: (detail: string) => new ShareError(3208, 400, detail),
  limitExceeded: (detail: string) => new ShareError(3209, 413, detail),
  uploadIncomplete: (detail: string) => new ShareError(3210, 400, detail),
  notFound: () => new ShareError(3211, 404, "分享不存在或无权访问"),
  expired: () => new ShareError(3212, 410, "分享已过期"),
  viewAuthRequired: () => new ShareError(3213, 401, "该分享为私有分享，只能在发布它的设备上访问"),
  importNotAllowed: () => new ShareError(3214, 403, "该分享不允许导入"),
  revoked: () => new ShareError(3218, 410, "分享已被发布者撤销"),
};
