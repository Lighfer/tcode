import assert from "node:assert/strict";
import { test } from "node:test";

import { isHubMessageExpired } from "../src/hubMessageExpiry.js";
import { hubControlEn, hubControlZh } from "../src/i18n/locales/hub-control.js";

test("到期时刻本身算已过期，与 Hub 只投递 expires_at 晚于当前时刻的消息一致", () => {
  const now = 1_000_000;

  assert.equal(isHubMessageExpired({ expiresAt: now - 1 }, now), true);
  assert.equal(isHubMessageExpired({ expiresAt: now }, now), true);
  assert.equal(isHubMessageExpired({ expiresAt: now + 1 }, now), false);
});

test("收件箱的已过期标注在中英文下都有文案", () => {
  assert.equal(hubControlZh["hub.inbox.expired"], "已过期");
  assert.equal(hubControlEn["hub.inbox.expired"], "Expired");
});
