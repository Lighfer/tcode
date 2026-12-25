import assert from "node:assert/strict";
import { mkdtemp, realpath, rename, rm, symlink, writeFile } from "node:fs/promises";
import { register } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { PlatformChannels } from "@tcode/shared";

const electronModuleSource =
  "export const app={show(){}}; export const BrowserWindow={fromWebContents(){return null},getFocusedWindow(){return null},getAllWindows(){return []}}; export const dialog={};";
const moduleHookSource = `export async function resolve(specifier, context, nextResolve) {
  if (specifier === "electron") {
    return {
      url: "data:text/javascript,${encodeURIComponent(electronModuleSource)}",
      shortCircuit: true,
      format: "module",
    };
  }
  return nextResolve(specifier, context);
}`;
register(`data:text/javascript,${encodeURIComponent(moduleHookSource)}`);

const { handleOpenAttachmentPaths, deliverPendingDeepLink, clearOAuthRoutesForWindow } =
  await import("./desktopOAuthDeepLink.js");

function createTargetWindow(id: number) {
  const sent: Array<{ channel: string; payload: unknown }> = [];
  const webContents = {
    id,
    send: (channel: string, payload: unknown) => {
      sent.push({ channel, payload });
    },
  };
  const window = {
    isDestroyed: () => false,
    webContents,
    isMinimized: () => false,
    isVisible: () => true,
    restore: () => {},
    show: () => {},
    focus: () => {},
  };
  return { window, webContents, sent };
}

test("用 TCode 打开普通本机文件会授权预览并投递规范路径", async () => {
  const dir = await mkdtemp(join(tmpdir(), "tcode-open-file-"));
  const target = createTargetWindow(701);
  try {
    const filePath = join(dir, "note.txt");
    await writeFile(filePath, "open attachment", "utf8");
    deliverPendingDeepLink(target.webContents as never);
    await handleOpenAttachmentPaths(
      [filePath, "relative.txt", "\\\\server\\share\\note.txt"],
      { info: () => {}, warn: () => {} },
      {
        resolveApplicationWindow: () => target.window as never,
        authorizePreviewPath: async (path) => realpath(path),
      },
    );
    assert.deepEqual(target.sent, [
      {
        channel: PlatformChannels.OpenAttachmentPaths,
        payload: [await realpath(filePath)],
      },
    ]);
  } finally {
    clearOAuthRoutesForWindow(701);
    await rm(dir, { recursive: true, force: true });
  }
});

test("预览授权期间原路径被替换为新文件时丢弃附件", async () => {
  const dir = await mkdtemp(join(tmpdir(), "tcode-open-file-replace-"));
  const target = createTargetWindow(702);
  const warnings: string[] = [];
  try {
    const filePath = join(dir, "replace.txt");
    await writeFile(filePath, "original", "utf8");
    deliverPendingDeepLink(target.webContents as never);
    await handleOpenAttachmentPaths(
      [filePath],
      { info: () => {}, warn: (message) => warnings.push(String(message)) },
      {
        resolveApplicationWindow: () => target.window as never,
        authorizePreviewPath: async (path) => {
          const replacementPath = join(dir, "replacement.tmp");
          await writeFile(replacementPath, "replacement content", "utf8");
          await rename(replacementPath, path);
          return realpath(path);
        },
      },
    );
    assert.deepEqual(target.sent, []);
    assert.ok(warnings.some((message) => message.includes("预览授权失败")));
  } finally {
    clearOAuthRoutesForWindow(702);
    await rm(dir, { recursive: true, force: true });
  }
});

test("用 TCode 打开符号链接文件会被拒绝", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "tcode-open-file-link-"));
  const target = createTargetWindow(703);
  try {
    const filePath = join(dir, "real.txt");
    const linkPath = join(dir, "link.txt");
    await writeFile(filePath, "real", "utf8");
    try {
      await symlink(filePath, linkPath, "file");
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === "EPERM" || code === "EACCES" || code === "EINVAL") {
        t.skip(`当前环境无法创建文件链接（${code}）`);
        return;
      }
      throw error;
    }
    let authorizeCalls = 0;
    deliverPendingDeepLink(target.webContents as never);
    await handleOpenAttachmentPaths(
      [linkPath],
      { info: () => {}, warn: () => {} },
      {
        resolveApplicationWindow: () => target.window as never,
        authorizePreviewPath: async (path) => {
          authorizeCalls += 1;
          return realpath(path);
        },
      },
    );
    assert.equal(authorizeCalls, 0);
    assert.deepEqual(target.sent, []);
  } finally {
    clearOAuthRoutesForWindow(703);
    await rm(dir, { recursive: true, force: true });
  }
});
