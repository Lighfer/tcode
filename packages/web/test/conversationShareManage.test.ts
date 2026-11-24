import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { registerHooks } from "node:module";
import { join } from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import * as ReactNamespace from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

// tsx 跨包导入未命中单一 tsconfig include 的 .tsx 时默认降级为 React.createElement。
(globalThis as { React?: unknown }).React ??= ReactNamespace;

const UI_SRC_DIR = join(process.cwd(), "packages/ui/src");

// Node 单元测试下忽略 .css 导入，并在使用 packages/web/tsconfig.json 运行时解析 UI 的 @/ 别名。
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("@/")) {
      const mapped = pathToFileURL(join(UI_SRC_DIR, specifier.slice(2))).href;
      return nextResolve(mapped, context);
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url.endsWith(".css")) {
      return { format: "module", shortCircuit: true, source: "export default {};" };
    }
    if (/\.(png|jpg|jpeg|webp|svg|gif)$/i.test(url)) {
      return {
        format: "module",
        shortCircuit: true,
        source: `export default ${JSON.stringify(url)};`,
      };
    }
    return nextLoad(url, context);
  },
});

const {
  conversationShareManagePath,
  isConversationSharePath,
  resolveConversationShareCodeFromPath,
  resolveConversationShareManageLocale,
} = await import("../src/share/conversationShareRoute.js");
const { resolveConversationShareRouteLocale } =
  await import("../src/share/conversationSharePreviewClient.js");
const { MockConversationSharePreviewClient } =
  await import("../src/share/mockConversationSharePreviewClient.js");
const { ConversationShareLandingPage, ConversationShareLandingStatus, ShareBrandMark } =
  await import("../src/share/ConversationShareLandingPage.js");
const { ConversationShareManageClient } =
  await import("../src/share-manage/conversationShareManageClient.js");
const { MockConversationShareManageClient } =
  await import("../src/share-manage/mockConversationShareManageClient.js");
const { ConversationShareManageLoader } =
  await import("../src/share-manage/ConversationShareManagePage.js");

test("分享管理路由优先匹配中英文路径且不与分享码路由混淆", () => {
  assert.equal(resolveConversationShareManageLocale("/share/manage"), "en-US");
  assert.equal(resolveConversationShareManageLocale("/share/manage/"), "en-US");
  assert.equal(resolveConversationShareManageLocale("/cn/share/manage"), "zh-CN");
  assert.equal(resolveConversationShareManageLocale("/cn/share/manage/"), "zh-CN");
  assert.equal(resolveConversationShareManageLocale("/share/abc123"), null);

  assert.equal(conversationShareManagePath("en-US"), "/share/manage");
  assert.equal(conversationShareManagePath("zh-CN"), "/cn/share/manage");

  assert.equal(isConversationSharePath("/cn/share/abc"), true);
  assert.equal(resolveConversationShareCodeFromPath("/cn/share/abc"), "abc");
  assert.equal(resolveConversationShareRouteLocale("/cn/share/abc"), "zh-CN");
  assert.equal(resolveConversationShareRouteLocale("/share/abc"), "en-US");
});

test("Mock 预览支持已撤销（410/3218），落地页对已撤销与鉴权状态不显示云端登录入口", async () => {
  const mockPreview = new MockConversationSharePreviewClient();
  await assert.rejects(
    () => mockPreview.getPreview("mock-revoked"),
    (err: unknown) =>
      typeof err === "object" &&
      err !== null &&
      "kind" in err &&
      "status" in err &&
      "code" in err &&
      err.kind === "revoked" &&
      err.status === 410 &&
      err.code === 3218,
  );

  const revokedMarkup = renderToStaticMarkup(
    createElement(ConversationShareLandingStatus, {
      state: { kind: "error", error: "revoked" },
      locale: "zh-CN",
      onRetry: () => {},
    }),
  );
  assert.match(revokedMarkup, /分享已撤销/);
  assert.doesNotMatch(revokedMarkup, /重试/);

  const unauthMarkup = renderToStaticMarkup(
    createElement(ConversationShareLandingStatus, {
      state: { kind: "login_required" },
      locale: "zh-CN",
      loginCopy: {
        title: "此浏览器暂无分享管理凭据",
        description: "TCode 不提供网页云账户登录。",
      },
    }),
  );
  assert.match(unauthMarkup, /TCode 不提供网页云账户登录/);
  assert.doesNotMatch(unauthMarkup, /ZCode|Z\.ai|BigModel|oauth/iu);

  const brandMarkup = renderToStaticMarkup(createElement(ShareBrandMark));
  assert.equal(brandMarkup, '<span data-share-brand-wordmark="true">TCode</span>');
});

test("管理页客户端正确调用 /shares/mine* 与 capabilities 契约并分类 401/410 错误", async () => {
  const now = Date.now();
  const sampleItem = {
    share_id: "s-1",
    share_code: "code-1",
    share_url: "http://hub.local/share/code-1",
    title: "测试会话",
    access_mode: "public_readonly" as const,
    status: "active" as const,
    created_at: now - 10_000,
    expires_at: now + 3_600_000,
  };

  const calls: Array<{ url: string; method: string; auth: string | null }> = [];
  const client = new ConversationShareManageClient({
    baseUrl: "http://hub.local/api/v1",
    fetchImpl: async (input, init) => {
      const url = String(input);
      const headers = new Headers(init?.headers);
      calls.push({ url, method: init?.method ?? "GET", auth: headers.get("Authorization") });

      if (headers.get("Authorization") === "Bearer expired") {
        return new Response(JSON.stringify({ code: 3201, msg: "Unauthorized" }), {
          status: 401,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.endsWith("/shares/capabilities")) {
        return new Response(
          JSON.stringify({
            code: 0,
            msg: "",
            data: { ttl_ms: 86_400_000, min_ttl_ms: 3_600_000, max_ttl_ms: 604_800_000 },
          }),
          { status: 200 },
        );
      }
      if (url.includes("/shares/mine?")) {
        return new Response(JSON.stringify({ code: 0, msg: "", data: { items: [sampleItem] } }), {
          status: 200,
        });
      }
      if (url.endsWith("/shares/mine/s-1/revoke")) {
        return new Response(
          JSON.stringify({ code: 0, msg: "", data: { ...sampleItem, status: "revoked" } }),
          { status: 200 },
        );
      }
      if (url.endsWith("/shares/mine/s-1/restore")) {
        return new Response(
          JSON.stringify({ code: 0, msg: "", data: { ...sampleItem, status: "active" } }),
          { status: 200 },
        );
      }
      if (init?.method === "PATCH") {
        return new Response(
          JSON.stringify({
            code: 0,
            msg: "",
            data: { ...sampleItem, access_mode: "public_importable" },
          }),
          { status: 200 },
        );
      }
      if (init?.method === "DELETE") {
        return new Response(JSON.stringify({ code: 0, msg: "", data: null }), { status: 200 });
      }
      return new Response("{}", { status: 404 });
    },
  });

  const ttl = await client.ttlOptions("tok-1");
  assert.deepEqual(ttl, { defaultMs: 86_400_000, minMs: 3_600_000, maxMs: 604_800_000 });
  const list = await client.list("tok-1");
  assert.equal(list.items.length, 1);
  const patched = await client.update("tok-1", "s-1", { access_mode: "public_importable" });
  assert.equal(patched.access_mode, "public_importable");
  const revoked = await client.revoke("tok-1", "s-1");
  assert.equal(revoked.status, "revoked");
  const restored = await client.restore("tok-1", "s-1");
  assert.equal(restored.status, "active");
  await client.remove("tok-1", "s-1");

  await assert.rejects(
    () => client.list("expired"),
    (err: unknown) =>
      typeof err === "object" &&
      err !== null &&
      "kind" in err &&
      err.kind === "authentication_required",
  );
  assert.equal(
    calls.every((call) => call.auth?.startsWith("Bearer ")),
    true,
  );
});

test("管理页与 Web 源码遵守无云端登录、TCode 品牌与零旧品牌门禁", async () => {
  const manageMock = new MockConversationShareManageClient("http://localhost:5173");
  const mockPage = await manageMock.list("mock-owner-token");
  assert.equal(mockPage.items.length, 20);
  assert.equal(mockPage.next_cursor, "20");

  const manageInitialMarkup = renderToStaticMarkup(
    createElement(ConversationShareManageLoader, {
      client: manageMock,
      getAccessToken: () => null,
      onLogout: () => {},
      locale: "zh-CN",
      theme: "zai-light",
    }),
  );
  assert.match(manageInitialMarkup, /TCode/);
  assert.doesNotMatch(manageInitialMarkup, /ZCode|Z\.ai|BigModel/iu);

  const previewPageMarkup = renderToStaticMarkup(
    createElement(ConversationShareLandingPage, {
      shareCode: "mock-import",
      locale: "zh-CN",
      theme: "zai-light",
      manageHref: "/cn/share/manage",
      preview: {
        schema_version: 1,
        unsupportedRowCount: 0,
        share: {
          title: "标题",
          access_mode: "public_importable",
          created_at: 1_700_000_000_000,
          expires_at: 1_700_086_400_000,
        },
        rows: [],
        artifacts: [],
        integrity: {
          projection_sha256: "a".repeat(64),
          artifact_set_sha256: "b".repeat(64),
        },
      },
    }),
  );
  assert.match(previewPageMarkup, /href="\/cn\/share\/manage"/);
  assert.doesNotMatch(previewPageMarkup, /ZCode/u);

  async function collectWebSources(dir: string): Promise<string[]> {
    const entries = await readdir(dir, { withFileTypes: true });
    const files: string[] = [];
    for (const entry of entries) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) files.push(...(await collectWebSources(full)));
      else if (/\.(ts|tsx)$/.test(entry.name)) files.push(full);
    }
    return files;
  }

  for (const file of await collectWebSources("packages/web/src")) {
    const content = await readFile(file, "utf8");
    assert.doesNotMatch(content, /\bkcode\b/iu, `Web 源码出现旧品牌 kcode: ${file}`);
    assert.doesNotMatch(content, /\bZCode\b/u, `Web 源码出现上游品牌 ZCode: ${file}`);
    assert.doesNotMatch(
      content,
      /\/share\/callback|WebRegionalLoginActions|zaiWebOAuthProvider/u,
      `Web 源码不允许恢复官方 OAuth: ${file}`,
    );
  }
});
