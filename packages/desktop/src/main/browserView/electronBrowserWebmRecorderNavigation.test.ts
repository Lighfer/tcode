import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { isAllowedRecorderNavigationUrl } from "./electronBrowserWebmRecorderNavigation.js";

test("仅允许加载当前临时录制 HTML 的 file URL", () => {
  const expectedPath = join(process.cwd(), ".agent-runtime", "tmp-recorder.html");
  const expectedUrl = pathToFileURL(expectedPath).href;
  assert.equal(isAllowedRecorderNavigationUrl(expectedUrl, expectedPath), true);

  if (process.platform === "win32") {
    assert.equal(
      isAllowedRecorderNavigationUrl(
        expectedUrl.replace(/^file:\/\/\/[A-Z]:/, (m) => m.toLowerCase()),
        expectedPath,
      ),
      true,
    );
  }
});

test("拒绝跳出临时录制 HTML 的其它本地文件、外链与带查询参数 URL", () => {
  const expectedPath = join(process.cwd(), ".agent-runtime", "tmp-recorder.html");
  const otherFileUrl = pathToFileURL(join(process.cwd(), ".agent-runtime", "other.html")).href;
  const expectedUrl = pathToFileURL(expectedPath).href;

  assert.equal(isAllowedRecorderNavigationUrl(otherFileUrl, expectedPath), false);
  assert.equal(
    isAllowedRecorderNavigationUrl(`${expectedUrl}?next=https://example.com`, expectedPath),
    false,
  );
  assert.equal(isAllowedRecorderNavigationUrl(`${expectedUrl}#redirect`, expectedPath), false);
  assert.equal(isAllowedRecorderNavigationUrl("https://example.com/", expectedPath), false);
  assert.equal(isAllowedRecorderNavigationUrl("about:blank", expectedPath), false);
  assert.equal(isAllowedRecorderNavigationUrl("not-a-valid-url", expectedPath), false);
});
