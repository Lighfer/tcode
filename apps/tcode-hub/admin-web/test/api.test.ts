import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { describeError } from "../src/api/describeError.js";
import { ApiError, interpretResponse } from "../src/api/client.js";
import { translate, type Translate } from "../src/i18n/translate.js";

const tZh: Translate = (key, params) => translate("zh", key, params);
const tEn: Translate = (key, params) => translate("en", key, params);

function success(data: unknown): string {
  return JSON.stringify({ code: 200, success: true, msg: "success", data });
}

function failure(code: number, msg: string): string {
  return JSON.stringify({ code, success: false, msg, data: null });
}

describe("interpretResponse", () => {
  it("成功响应返回信封中的数据", () => {
    assert.deepEqual(interpretResponse(200, success({ count: 3 }), null), { count: 3 });
  });

  it("失败响应抛出带状态码与服务端消息的 ApiError", () => {
    assert.throws(
      () => interpretResponse(409, failure(409, "revision 冲突"), null),
      (error: unknown) =>
        error instanceof ApiError && error.status === 409 && error.message === "revision 冲突",
    );
  });

  it("限流响应携带 Retry-After 秒数", () => {
    assert.throws(
      () => interpretResponse(429, failure(429, "太频繁"), "42"),
      (error: unknown) => error instanceof ApiError && error.retryAfterSeconds === 42,
    );
  });

  it("无法解析的 Retry-After 被忽略", () => {
    assert.throws(
      () => interpretResponse(429, failure(429, "太频繁"), "soon"),
      (error: unknown) => error instanceof ApiError && error.retryAfterSeconds === undefined,
    );
  });

  it("非 JSON 响应体退化为截断后的原文", () => {
    assert.throws(
      () => interpretResponse(502, "<html>Bad Gateway</html>", null),
      (error: unknown) =>
        error instanceof ApiError && error.status === 502 && error.message.includes("Bad Gateway"),
    );
  });

  it("空响应体使用状态码作为消息", () => {
    assert.throws(
      () => interpretResponse(500, "", null),
      (error: unknown) => error instanceof ApiError && error.message === "HTTP 500",
    );
  });

  it("2xx 但不是成功信封时按失败处理", () => {
    assert.throws(() => interpretResponse(200, "ok", null), ApiError);
  });
});

describe("describeError", () => {
  it("网络不通使用专门的提示", () => {
    assert.equal(
      describeError(new ApiError(0, "network"), tZh),
      "无法连接到 Hub，请检查网络后重试",
    );
  });

  it("登录失效与限流不附加服务端详情", () => {
    assert.equal(describeError(new ApiError(401, "未登录"), tZh), "登录已失效，请重新登录");
    assert.equal(
      describeError(new ApiError(429, "登录失败次数过多"), tEn),
      "Too many requests. Try again later",
    );
  });

  it("其余状态在概述后附加服务端详情", () => {
    assert.equal(
      describeError(new ApiError(409, "revision 冲突"), tZh),
      "与现有内容冲突：revision 冲突",
    );
    assert.equal(
      describeError(new ApiError(422, "sha512 不匹配"), tEn),
      "Validation failed: sha512 不匹配",
    );
  });

  it("5xx 归为 Hub 内部错误", () => {
    assert.equal(
      describeError(new ApiError(500, "服务内部错误"), tEn),
      "Internal Hub error: 服务内部错误",
    );
  });

  it("非 ApiError 异常按通用失败处理", () => {
    assert.equal(describeError(new Error("boom"), tEn), "Operation failed: boom");
  });
});
