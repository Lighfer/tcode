import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  buildBrowserLocalFileOpenTarget,
  buildNewTabFileOpenTarget,
} from "../src/app-shell/newTabLauncherNavigation.js";
import { nonHtmlLocalFilePath } from "../src/browser-use/UnifiedBrowserView.js";

const UI_SRC_DIR = join(dirname(fileURLToPath(import.meta.url)), "../src");

test("新标签页搜索文件携带当前工作区身份，远程会话不落到本机同名路径", () => {
  const local = buildNewTabFileOpenTarget("/project/src/index.ts", {
    workspacePath: "/project",
    workspaceIdentity: "local:/project",
  });
  assert.deepEqual(local, {
    path: "/project/src/index.ts",
    label: "index.ts",
    workspacePath: "/project",
    workspaceIdentity: "local:/project",
    workspaceRemoteSessionId: undefined,
  });
  assert.equal("serviceScope" in local, false);

  const remote = buildNewTabFileOpenTarget("C:\\workspace\\report.docx", {
    workspacePath: "C:\\workspace",
    workspaceIdentity: "remote:ssh:dev:C:\\workspace",
    remoteSessionId: "ssh-session-1",
  });
  assert.equal(remote.workspaceIdentity, "remote:ssh:dev:C:\\workspace");
  assert.equal(remote.workspaceRemoteSessionId, "ssh-session-1");
  assert.equal(remote.label, "report.docx");
});

test("浏览器本地文件本机走 base-local，远程身份与 remoteSessionId 原样传递", () => {
  const local = buildBrowserLocalFileOpenTarget("/tmp/report.pdf", {
    workspacePath: "/project",
    workspaceIdentity: "local:/project",
  });
  assert.deepEqual(local, {
    path: "/tmp/report.pdf",
    label: "report.pdf",
    workspacePath: "/tmp",
    serviceScope: "base-local",
  });

  const remote = buildBrowserLocalFileOpenTarget("C:\\project\\chart.xlsx", {
    workspacePath: "C:\\project",
    workspaceIdentity: "remote:wsl:ubuntu:C:\\project",
    remoteSessionId: "wsl-session-2",
  });
  assert.deepEqual(remote, {
    path: "C:\\project\\chart.xlsx",
    label: "chart.xlsx",
    workspacePath: "C:\\project",
    workspaceIdentity: "remote:wsl:ubuntu:C:\\project",
    workspaceRemoteSessionId: "wsl-session-2",
  });
  assert.equal("serviceScope" in remote, false);
});

test("内置浏览器只把非 HTML 本地普通文件转交预览，拒绝 HTML、UNC 与带 host 的 file URL", () => {
  assert.equal(nonHtmlLocalFilePath("file:///workspace/report.pdf"), "/workspace/report.pdf");
  assert.equal(
    nonHtmlLocalFilePath("file:///C:/workspace/report.docx"),
    "C:/workspace/report.docx",
  );
  assert.equal(nonHtmlLocalFilePath("file:///workspace/index.html"), null);
  assert.equal(nonHtmlLocalFilePath("file:///workspace/page.HTM"), null);
  assert.equal(nonHtmlLocalFilePath("file://server/share/report.pdf"), null);
  assert.equal(nonHtmlLocalFilePath("file:///%5C%5Cserver%5Cshare%5Creport.pdf"), null);
});

test("右面板新标签页与两种内置浏览器视图均已接入新回调", async () => {
  const panel = await readFile(join(UI_SRC_DIR, "app-shell/AnimatedSidePanePanel.tsx"), "utf8");
  assert.match(panel, /<NewTabLauncher[\s\S]*?onOpenFile=/u);
  assert.equal((panel.match(/onOpenLocalFile=\{openBrowserLocalFile\}/gu) ?? []).length, 2);
  assert.match(panel, /resolveOpenTabLauncherItemIds\([\s\S]*?supportsEmbeddedBrowser/u);
});
