import assert from "node:assert/strict";
import test from "node:test";
import {
  decodeLocalOpenPath,
  openFileUrlInDefaultApp,
  openPathInDefaultApp,
  openPathInFileManager,
  revealFileInFileManager,
} from "./desktopMainIpcHelpers.js";

const silentLogger = { info: () => {}, warn: () => {} };

test("decodeLocalOpenPath 能正确解码含中文与空格的 file:// URL 及普通本地路径", () => {
  const encoded = decodeLocalOpenPath(
    "file:///C:/Users/%E5%BC%A0%E4%B8%89/My%20Docs/%E6%B5%8B%E8%AF%95%20%E6%96%87%E6%A1%A3.txt",
  );
  assert.equal(encoded.error, undefined);
  assert.match(encoded.path ?? "", /张三[\\/]My Docs[\\/]测试 文档\.txt$/);

  const rawUnicode = decodeLocalOpenPath("file:///C:/工作目录/测试 报告/report final.pdf");
  assert.equal(rawUnicode.error, undefined);
  assert.match(rawUnicode.path ?? "", /工作目录[\\/]测试 报告[\\/]report final\.pdf$/);

  const plain = decodeLocalOpenPath("  C:/工作目录/空白 文件夹/说明.md  ");
  assert.equal(plain.error, undefined);
  assert.match(plain.path ?? "", /工作目录[\\/]空白 文件夹[\\/]说明\.md$/);
});

test("decodeLocalOpenPath 对空路径或非法 file:// URI 返回明确错误", () => {
  assert.deepEqual(decodeLocalOpenPath("   "), { error: "empty path" });
  const badUrl = decodeLocalOpenPath("file://[invalid");
  assert.equal(badUrl.path, undefined);
  assert.ok(badUrl.error && badUrl.error.length > 0);
});

test("openFileUrlInDefaultApp 将编码与未编码中文空格 file URL 解码后交给默认应用打开", async () => {
  const openedTargets: string[] = [];
  const deps = {
    resolveRealpath: async (target: string) => target,
    openPath: async (target: string) => {
      openedTargets.push(target);
      return "";
    },
  };

  const first = await openFileUrlInDefaultApp(
    "file:///C:/%E6%B5%8B%E8%AF%95%E7%9B%AE%E5%BD%95/%E7%A9%BA%E6%A0%BC%20%E6%96%87%E4%BB%B6.docx",
    silentLogger,
    deps,
  );
  const second = await openFileUrlInDefaultApp(
    "file:///D:/中文 目录/架构 说明.md",
    silentLogger,
    deps,
  );

  assert.deepEqual(first, { success: true });
  assert.deepEqual(second, { success: true });
  assert.equal(openedTargets.length, 2);
  assert.match(openedTargets[0] ?? "", /测试目录[\\/]空格 文件\.docx$/);
  assert.match(openedTargets[1] ?? "", /中文 目录[\\/]架构 说明\.md$/);
});

test("openPathInDefaultApp 在路径规范化与 realpath 失败时回退原规范化路径并传递错误", async () => {
  const openedTargets: string[] = [];
  const okResult = await openPathInDefaultApp("C:/用户/桌面/需求 文档.txt", silentLogger, {
    resolveRealpath: async () => {
      throw new Error("ENOENT");
    },
    openPath: async (target) => {
      openedTargets.push(target);
      return "";
    },
  });
  assert.deepEqual(okResult, { success: true });
  assert.match(openedTargets[0] ?? "", /用户[\\/]桌面[\\/]需求 文档\.txt$/);

  const errResult = await openPathInDefaultApp("C:/locked/文件.txt", silentLogger, {
    resolveRealpath: async (target) => target,
    openPath: async () => "Access denied",
  });
  assert.deepEqual(errResult, { success: false, error: "Access denied" });
});

test("openPathInFileManager 与 revealFileInFileManager 按文件定位或目录打开处理中文与空格路径", async () => {
  const revealedFiles: string[] = [];
  const openedDirs: string[] = [];

  const fileRes = await revealFileInFileManager(
    "file:///C:/%E4%B8%AD%E6%96%87%20%E7%9B%AE%E5%BD%95/%E6%97%A5%E5%BF%97%2001.log",
    silentLogger,
    {
      resolveRealpath: async (target) => target,
      isFilePath: async () => true,
      showItemInFolder: (target) => revealedFiles.push(target),
      openPath: async () => {
        throw new Error("不应在文件分支调用 openPath");
      },
    },
  );
  assert.deepEqual(fileRes, { success: true });
  assert.match(revealedFiles[0] ?? "", /中文 目录[\\/]日志 01\.log$/);

  const dirRes = await openPathInFileManager("C:/中文 目录/构建 产物", silentLogger, {
    platform: "win32",
    resolveRealpath: async (target) => target,
    isFilePath: async () => false,
    showItemInFolder: () => {
      throw new Error("不应在目录分支调用 showItemInFolder");
    },
    openPath: async (target) => {
      openedDirs.push(target);
      return "";
    },
  });
  assert.deepEqual(dirRes, { success: true });
  assert.match(openedDirs[0] ?? "", /中文 目录[\\/]构建 产物$/);
});
