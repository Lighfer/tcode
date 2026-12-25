import assert from "node:assert/strict";
import test from "node:test";
import {
  conversationShareArtifactUrlMaxMinutes,
  conversationShareManagedItemSchema,
  conversationShareManagedListSchema,
} from "./conversation-share-manage.js";

const BASE_ITEM = {
  share_id: "share-1",
  share_code: "code-1",
  share_url: "http://hub.test/cn/share/code-1",
  title: "分享标题",
  access_mode: "public_importable" as const,
  status: "active" as const,
  created_at: 1000,
  expires_at: 2000,
};

test("管理项契约：旧 Hub 缺少 artifact_url_max_ttl_seconds 时仍可解析", () => {
  const parsed = conversationShareManagedListSchema.parse({ items: [BASE_ITEM] });
  assert.equal(parsed.items[0]?.artifact_url_max_ttl_seconds, undefined);
  assert.equal(conversationShareArtifactUrlMaxMinutes(parsed.items[0]!), undefined);
});

test("管理项契约：接受真实秒数并拒绝负数或非整数，换算分钟向上取整", () => {
  const parsed = conversationShareManagedItemSchema.parse({
    ...BASE_ITEM,
    artifact_url_max_ttl_seconds: 3600,
  });
  assert.equal(parsed.artifact_url_max_ttl_seconds, 3600);
  assert.equal(conversationShareArtifactUrlMaxMinutes(parsed), 60);
  assert.equal(conversationShareArtifactUrlMaxMinutes({ artifact_url_max_ttl_seconds: 1 }), 1);
  assert.equal(conversationShareArtifactUrlMaxMinutes({ artifact_url_max_ttl_seconds: 60 }), 1);
  assert.equal(conversationShareArtifactUrlMaxMinutes({ artifact_url_max_ttl_seconds: 61 }), 2);
  assert.equal(conversationShareArtifactUrlMaxMinutes({ artifact_url_max_ttl_seconds: 0 }), 0);

  for (const invalid of [-1, 1.5, "600"]) {
    assert.equal(
      conversationShareManagedItemSchema.safeParse({
        ...BASE_ITEM,
        artifact_url_max_ttl_seconds: invalid,
      }).success,
      false,
    );
  }
});
