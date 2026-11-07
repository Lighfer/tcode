import assert from "node:assert/strict";
import test from "node:test";
import {
  rebaseMarkdownRelativeTarget,
  resolveMarkdownDocumentBaseDirectory,
} from "../src/lib/markdownFileLink.js";

test("文档在工作区子目录时，基准目录是相对工作区根的目录", () => {
  assert.equal(
    resolveMarkdownDocumentBaseDirectory("C:\\ws", "C:\\ws\\preview-samples\\sample.md"),
    "preview-samples",
  );
  assert.equal(
    resolveMarkdownDocumentBaseDirectory("/home/u/ws", "/home/u/ws/docs/a/b.md"),
    "docs/a",
  );
});

test("文档直接放在工作区根时，基准目录为空串", () => {
  assert.equal(resolveMarkdownDocumentBaseDirectory("/home/u/ws", "/home/u/ws/README.md"), "");
  assert.equal(resolveMarkdownDocumentBaseDirectory("C:\\ws\\", "C:\\ws\\README.md"), "");
});

test("Windows 盘符路径比较不区分大小写，保留文档目录原有大小写", () => {
  assert.equal(resolveMarkdownDocumentBaseDirectory("C:/ws", "c:/ws/Docs/a.md"), "Docs");
  // POSIX 路径区分大小写：大小写不同就不在工作区内。
  assert.equal(
    resolveMarkdownDocumentBaseDirectory("/home/u/ws", "/home/u/WS/docs/a.md"),
    undefined,
  );
});

test("相对文档路径按工作区根相对路径处理", () => {
  assert.equal(resolveMarkdownDocumentBaseDirectory("/home/u/ws", "docs/a.md"), "docs");
  assert.equal(resolveMarkdownDocumentBaseDirectory("/home/u/ws", "./docs/a.md"), "docs");
  assert.equal(resolveMarkdownDocumentBaseDirectory("/home/u/ws", "a.md"), "");
});

test("文档在工作区外或信息不全时不给基准目录，调用方保持按工作区根解析", () => {
  assert.equal(resolveMarkdownDocumentBaseDirectory("/home/u/ws", "/home/u/other/a.md"), undefined);
  assert.equal(resolveMarkdownDocumentBaseDirectory("/home/u/ws", "../a.md"), undefined);
  assert.equal(resolveMarkdownDocumentBaseDirectory(undefined, "/home/u/ws/a.md"), undefined);
  assert.equal(resolveMarkdownDocumentBaseDirectory("/home/u/ws", undefined), undefined);
  assert.equal(resolveMarkdownDocumentBaseDirectory("/home/u/ws", ""), undefined);
});

test("文档相对目标改写为工作区根相对路径", () => {
  assert.equal(
    rebaseMarkdownRelativeTarget("preview-samples", "sample.png"),
    "./preview-samples/sample.png",
  );
  assert.equal(
    rebaseMarkdownRelativeTarget("preview-samples", "./img/a.png"),
    "./preview-samples/img/a.png",
  );
  assert.equal(
    rebaseMarkdownRelativeTarget("docs/guide", "../assets/a.png"),
    "./docs/assets/a.png",
  );
  assert.equal(rebaseMarkdownRelativeTarget("", "sample.png"), "./sample.png");
});

test("改写保留文件链接的行号与列号", () => {
  assert.equal(rebaseMarkdownRelativeTarget("docs", "a.md:12"), "./docs/a.md:12");
  assert.equal(rebaseMarkdownRelativeTarget("docs", "a.md:12:3"), "./docs/a.md:12:3");
});

test("外链、锚点、绝对路径与主目录路径不改写", () => {
  for (const href of [
    "https://example.com/a.png",
    "http://example.com/a.png",
    "mailto:a@example.com",
    "data:image/png;base64,AAAA",
    "file:///home/u/ws/a.png",
    "file:///C:/ws/a.png",
    "#section",
    "/abs/a.png",
    "~/a.png",
    "C:/ws/a.png",
    "\\\\server\\share\\a.png",
  ]) {
    assert.equal(rebaseMarkdownRelativeTarget("docs", href), null, href);
  }
});

test("越过工作区根的目标不改写", () => {
  assert.equal(rebaseMarkdownRelativeTarget("docs", "../../x.png"), null);
  assert.equal(rebaseMarkdownRelativeTarget("", "../x.png"), null);
});
