import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createTelemetryCore } from "../src/telemetry/telemetryCore.js";

const RENDERER_CONTEXT = {
  clientTimezone: "Asia/Shanghai",
  clientLanguage: "zh-CN",
  screenResolution: "1920x1080",
};

test("遥测总开关关闭时，启动、每日活跃与事件上报都不发起网络请求", async (t) => {
  const homeDir = await mkdtemp(join(tmpdir(), "tcode-telemetry-off-"));
  t.after(() => rm(homeDir, { recursive: true, force: true }));
  const requestedUrls: string[] = [];
  const core = createTelemetryCore({
    homeDir,
    fetchImpl: async (input) => {
      requestedUrls.push(String(input));
      throw new Error("遥测总开关关闭时不应发起网络请求");
    },
  });

  await core.reportAppLaunch(RENDERER_CONTEXT);
  await core.reportAppDailyActive(RENDERER_CONTEXT);
  await core.reportEvent({
    context: RENDERER_CONTEXT,
    elementName: "test_event",
    eventRegion: "test",
    eventType: "click",
    eventExtraDetail: {},
  });

  assert.deepEqual(requestedUrls, []);
});
