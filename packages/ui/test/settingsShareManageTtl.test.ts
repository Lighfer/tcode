import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { ConversationShareManagedItem, IPlatformService } from "@tcode/shared";
import {
  ManagedShareRow,
  resolveShareManageConfirmDescription,
} from "../src/conversation-share-interaction/SettingsShareManagementRow.js";
import { PlatformProvider } from "../src/hooks/usePlatform.js";
import { TCodeIntlProvider } from "../src/i18n/IntlProvider.js";
import enUS from "../src/i18n/locales/en-US.js";
import zhCN from "../src/i18n/locales/zh-CN.js";

function item(overrides: Partial<ConversationShareManagedItem> = {}): ConversationShareManagedItem {
  return {
    share_id: "share-1",
    share_code: "code-1",
    share_url: "http://hub.test/cn/share/code-1",
    title: "带附件的分享",
    access_mode: "public_importable",
    status: "active",
    created_at: Date.now() - 60_000,
    expires_at: Date.now() + 24 * 60 * 60 * 1000,
    ...overrides,
  };
}

test("撤销/删除确认文案按服务端真实 TTL 显示分钟数，旧 Hub 与 0 秒分别降级", () => {
  assert.deepEqual(
    resolveShareManageConfirmDescription({
      kind: "revoke",
      item: item({ artifact_url_max_ttl_seconds: 600 }),
    }),
    { id: "revokeDescriptionWithArtifactTtl", values: { minutes: 10 } },
  );
  assert.deepEqual(
    resolveShareManageConfirmDescription({
      kind: "delete",
      item: item({ artifact_url_max_ttl_seconds: 61 }),
    }),
    { id: "removeDescriptionWithArtifactTtl", values: { minutes: 2 } },
  );
  // 0 秒表示没有仍有效的附件地址：撤销不再提附件下载，删除沿用原删除文案。
  assert.deepEqual(
    resolveShareManageConfirmDescription({
      kind: "revoke",
      item: item({ artifact_url_max_ttl_seconds: 0 }),
    }),
    { id: "revokeDescriptionNoArtifactAccess" },
  );
  assert.deepEqual(
    resolveShareManageConfirmDescription({
      kind: "delete",
      item: item({ artifact_url_max_ttl_seconds: 0 }),
    }),
    { id: "removeDescription" },
  );
  // 旧 Hub 缺少字段时回退原有通用文案。
  assert.deepEqual(resolveShareManageConfirmDescription({ kind: "revoke", item: item() }), {
    id: "revokeDescription",
  });
  assert.deepEqual(resolveShareManageConfirmDescription({ kind: "delete", item: item() }), {
    id: "removeDescription",
  });
});

test("确认文案中英文键齐全且 {minutes} 会被实际分钟数替换", () => {
  for (const locale of [zhCN, enUS] as Record<string, string>[]) {
    for (const id of [
      "conversationShare.manage.revokeDescription",
      "conversationShare.manage.removeDescription",
      "conversationShare.manage.revokeDescriptionNoArtifactAccess",
      "conversationShare.manage.revokeDescriptionWithArtifactTtl",
      "conversationShare.manage.removeDescriptionWithArtifactTtl",
    ]) {
      assert.ok(locale[id], `缺少文案 ${id}`);
    }
    assert.match(
      locale["conversationShare.manage.revokeDescriptionWithArtifactTtl"]!,
      /\{minutes\}/u,
    );
    assert.match(
      locale["conversationShare.manage.removeDescriptionWithArtifactTtl"]!,
      /\{minutes\}/u,
    );
    assert.doesNotMatch(
      locale["conversationShare.manage.revokeDescriptionNoArtifactAccess"]!,
      /\{minutes\}/u,
    );
  }
  assert.match(
    zhCN["conversationShare.manage.revokeDescriptionWithArtifactTtl"]!,
    /最长仍可在 \{minutes\} 分钟内下载/u,
  );
  assert.match(
    enUS["conversationShare.manage.removeDescriptionWithArtifactTtl"]!,
    /up to \{minutes\} min/u,
  );
});

test("分享管理行渲染实际项目并展示生效状态", () => {
  const markup = renderToStaticMarkup(
    createElement(
      TCodeIntlProvider,
      { initialLocale: "zh-CN" },
      createElement(
        PlatformProvider,
        { platform: {} as IPlatformService },
        createElement(ManagedShareRow, {
          item: item({ artifact_url_max_ttl_seconds: 600 }),
          pending: false,
          onConfirm: () => {},
          onRestore: () => {},
        }),
      ),
    ),
  );
  assert.match(markup, /data-testid="share-management-item"/u);
  assert.match(markup, /带附件的分享/u);
  assert.match(markup, /data-share-status="active"/u);
});
