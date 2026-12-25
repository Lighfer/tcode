import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { ConversationShareTtlOptions } from "@tcode/shared";
import {
  browserExportFileName,
  canExportBrowserPage,
  exportBrowserPage,
} from "../src/browser-use/browserPageExport.js";
import {
  isLocalDesignPage,
  joinColor,
  shouldAutoShowDesignTools,
  splitColor,
} from "../src/browser-use/browserDesignProperties.js";
import {
  ConversationShareExpiryPicker,
  formatConversationShareTtl,
  resolveConversationSharePublishTtlMs,
} from "../src/conversation-share-interaction/ConversationShareExpiryPicker.js";
import { TCodeIntlProvider } from "../src/i18n/IntlProvider.js";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const noopWebviewEvents = {
  addEventListener: () => {},
  removeEventListener: () => {},
};

test("内置浏览器设计模式识别本地页面、颜色透明度拆分与导出 PNG/PDF 流程", async () => {
  assert.equal(isLocalDesignPage("http://localhost:5173/demo"), true);
  assert.equal(isLocalDesignPage("file:///C:/repo/index.html"), true);
  assert.equal(isLocalDesignPage("https://intranet.corp.local/app"), false);

  assert.equal(
    shouldAutoShowDesignTools(
      {
        isDesignDocument: false,
        cssVariableNames: ["--brand"],
        variants: [],
        slideCount: 0,
      },
      "http://127.0.0.1:3000/page.html",
    ),
    true,
  );
  assert.equal(
    shouldAutoShowDesignTools(
      {
        isDesignDocument: false,
        cssVariableNames: ["--brand"],
        variants: [],
        slideCount: 0,
      },
      "https://example.invalid/page.html",
    ),
    false,
  );

  assert.deepEqual(splitColor("rgba(18, 52, 86, 0.5)"), { hex: "#123456", alpha: 50 });
  assert.equal(joinColor("#123456", 100), "#123456");
  assert.equal(joinColor("#123456", 25), "rgba(18, 52, 86, 0.25)");

  assert.equal(browserExportFileName('  Demo / "Draft"?  ', "png"), "Demo Draft.png");
  assert.equal(browserExportFileName("", "pdf"), "page.pdf");
  assert.equal(canExportBrowserPage("http://127.0.0.1:3000"), true);
  assert.equal(canExportBrowserPage("about:blank"), false);

  const savedResult = await exportBrowserPage({
    kind: "png",
    webview: {
      ...noopWebviewEvents,
      getWebContentsId: () => 42,
      getTitle: () => "Design Review",
      printToPDF: async () => new Uint8Array([1, 2, 3]),
    },
    captureGuestPage: async ({ webContentsId }) => {
      assert.equal(webContentsId, 42);
      return { success: true, data: new ArrayBuffer(4) };
    },
    saveFile: async ({ suggestedName }) => {
      assert.equal(suggestedName, "Design Review.png");
      return { success: true, path: "C:/tmp/Design Review.png" };
    },
  });
  assert.deepEqual(savedResult, { status: "saved", path: "C:/tmp/Design Review.png" });

  const canceledPdf = await exportBrowserPage({
    kind: "pdf",
    webview: {
      ...noopWebviewEvents,
      getWebContentsId: () => 42,
      getTitle: () => "Deck",
      printToPDF: async () => new Uint8Array([9, 8]),
    },
    captureGuestPage: async () => ({ success: false }),
    saveFile: async () => ({ success: false, canceled: true }),
  });
  assert.deepEqual(canceledPdf, { status: "canceled" });
});

test("分享有效期选择器严格受服务端 ttlOptions 约束并按语言格式化选项", () => {
  const ttlOptions: ConversationShareTtlOptions = {
    defaultMs: 7 * DAY_MS,
    minMs: HOUR_MS,
    maxMs: 7 * DAY_MS,
  };
  assert.equal(resolveConversationSharePublishTtlMs(null, ttlOptions), undefined);
  assert.equal(resolveConversationSharePublishTtlMs(30 * DAY_MS, ttlOptions), undefined);
  assert.equal(resolveConversationSharePublishTtlMs(DAY_MS, ttlOptions), DAY_MS);

  const zhMarkup = renderToStaticMarkup(
    createElement(
      TCodeIntlProvider,
      { initialLocale: "zh-CN" },
      createElement(ConversationShareExpiryPicker, {
        options: ttlOptions,
        ttlMs: DAY_MS,
        onChange: () => {},
      }),
    ),
  );
  assert.match(zhMarkup, /data-testid="conversation-share-expiry-picker"/);
  assert.match(zhMarkup, /aria-label="有效期"/);

  const zhHour = formatConversationShareTtl(
    { formatMessage: (d, v) => `${d.id}:${String(v?.count ?? "")}` },
    2 * HOUR_MS,
  );
  assert.equal(zhHour, "conversationShare.ttl.hours:2");
});

test("红线禁渲染控件与旧品牌扫描：UI 源码不保留禁止开关、登录入口或 kcode", async () => {
  const settingsPage = await readFile("packages/ui/src/SettingsPage.tsx", "utf8");
  const settingsHelpers = await readFile("packages/ui/src/settingsPageHelpers.tsx", "utf8");
  const settingsSearch = await readFile(
    "packages/ui/src/settings-search/settingsSearchIndex.ts",
    "utf8",
  );
  const composer = await readFile("packages/ui/src/v4/ConversationComposer.tsx", "utf8");
  const welcome = await readFile("packages/ui/src/WelcomeScreen.tsx", "utf8");

  assert.doesNotMatch(settingsPage, /mobilePushEnabled|toggle_mobile_push/u);
  assert.doesNotMatch(settingsHelpers, /mobilePushEnabled/u);
  assert.doesNotMatch(settingsSearch, /mobilePushEnabled|StartPlan|CodingPlan|BotsDialog/u);
  assert.doesNotMatch(
    composer,
    /VoiceInputControls|useComposerVoiceInput|useMicrophonePermissionGuide/u,
  );
  assert.doesNotMatch(
    welcome,
    /StartPlanBalanceCard|CodingPlanQuotaResetDialog|CloudContentDialog/u,
  );

  async function collectSources(dir: string): Promise<string[]> {
    const entries = await readdir(dir, { withFileTypes: true });
    const out: string[] = [];
    for (const entry of entries) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) out.push(...(await collectSources(full)));
      else if (/\.(ts|tsx)$/.test(entry.name)) out.push(full);
    }
    return out;
  }

  for (const file of await collectSources("packages/ui/src")) {
    const content = await readFile(file, "utf8");
    assert.doesNotMatch(content, /\bkcode\b/iu, `发现遗留旧品牌标识符: ${file}`);
  }
});
