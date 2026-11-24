import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { resolveShareLifecycleStatus } from "../src/lib/shareStatus.js";

describe("分享管理台状态推导", () => {
  it("未过期且未撤销显示为有效期内", () => {
    assert.equal(
      resolveShareLifecycleStatus({ expiresAt: 2_000, revokedAt: null }, 1_000),
      "active",
    );
  });

  it("未过期但已撤销显示为已撤销", () => {
    assert.equal(
      resolveShareLifecycleStatus({ expiresAt: 2_000, revokedAt: 1_500 }, 1_600),
      "revoked",
    );
  });

  it("已过期优先于已撤销显示为已过期", () => {
    assert.equal(
      resolveShareLifecycleStatus({ expiresAt: 2_000, revokedAt: 1_500 }, 2_000),
      "expired",
    );
    assert.equal(
      resolveShareLifecycleStatus({ expiresAt: 2_000, revokedAt: null }, 2_500),
      "expired",
    );
  });
});
