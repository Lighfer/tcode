import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import { sha256CanonicalJson } from "../src/share/canonicalJson.js";
import { resolveOwnerId } from "../src/share/shareIdentity.js";
import { deviceToken, loadShareModules, sha256Hex, type ShareModules } from "./shareFixtures.js";

describe("规范化 JSON 摘要与客户端逐字节一致", () => {
  let modules: ShareModules;

  before(async () => {
    modules = await loadShareModules();
  });

  const acceptedSamples: Array<[string, unknown]> = [
    ["键顺序无关", { b: 1, a: { d: [3, 2, 1], c: null } }],
    ["中文、表情与代理对", { text: "你好，世界 😀 𠮷" }],
    ["转义与控制字符", { text: 'a"b\\c\n\t\u0001\u2028' }],
    ["数字边界", [0, -0, 1.5, 1e21, 1e-7, Number.MAX_SAFE_INTEGER]],
    ["空容器与布尔", { empty: {}, list: [], yes: true, no: false }],
    ["嵌套数组", [[1, [2, [3]]], { z: [{ y: 1 }] }]],
  ];

  for (const [label, value] of acceptedSamples) {
    it(`摘要一致：${label}`, () => {
      assert.equal(
        sha256CanonicalJson(value),
        modules.integrity.sha256ConversationShareJson(value),
      );
    });
  }

  const rejectedSamples: Array<[string, unknown]> = [
    ["孤立高代理项", { text: "\ud800" }],
    ["孤立低代理项", { text: "\udc00" }],
    ["NaN", { value: Number.NaN }],
    ["无穷大", [Number.POSITIVE_INFINITY]],
    ["undefined 属性", { value: undefined }],
    ["函数", { value: () => 1 }],
  ];

  for (const [label, value] of rejectedSamples) {
    it(`两端同样拒绝：${label}`, () => {
      assert.throws(() => sha256CanonicalJson(value));
      assert.throws(() => modules.integrity.sha256ConversationShareJson(value));
    });
  }
});

describe("设备令牌到所有者标识", () => {
  const token = deviceToken("identity");

  it("只把令牌的 SHA-256 作为所有者标识，不保留原文", () => {
    const ownerId = resolveOwnerId(`Bearer ${token}`);
    assert.equal(ownerId, sha256Hex(token));
    assert.ok(!ownerId?.includes(token));
  });

  it("Bearer 前缀不区分大小写并容忍首尾空白", () => {
    assert.equal(resolveOwnerId(`  bearer   ${token}  `), sha256Hex(token));
  });

  it("缺失、缺少前缀或格式不符的令牌视为匿名", () => {
    for (const header of [
      undefined,
      "",
      token,
      "Basic abc",
      `Bearer ${"x".repeat(31)}`,
      `Bearer ${token} extra`,
    ]) {
      assert.equal(resolveOwnerId(header), null);
    }
  });
});
