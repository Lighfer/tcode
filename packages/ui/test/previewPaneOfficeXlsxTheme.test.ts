import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const SOURCE_DIR = join(dirname(fileURLToPath(import.meta.url)), "../src");
const requireFromHere = createRequire(import.meta.url);

/** 去掉块注释与行注释，只检查真正参与运行的代码；说明性注释可以提到 isDark。 */
function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//gu, "").replace(/\/\/.*$/gmu, "");
}

test("xlsx 预览不向 XlsxViewer 传 isDark，表格区域固定使用库的浅色默认值", async () => {
  const source = await readFile(join(SOURCE_DIR, "previewPaneOfficeXlsxContent.tsx"), "utf8");

  assert.equal(
    /\bisDark\b/u.test(stripComments(source)),
    false,
    "previewPaneOfficeXlsxContent.tsx 的代码里出现了 isDark：深色模式会把无填充色的单元格画成近黑色，规格要求表格区域固定浅色",
  );
});

test("Office 预览入口不接收应用主题，xlsx 路径不随主题切换", async () => {
  const source = stripComments(
    await readFile(join(SOURCE_DIR, "previewPaneOfficeContent.tsx"), "utf8"),
  );

  assert.equal(
    /\bresolvedTheme\b/u.test(source),
    false,
    "previewPaneOfficeContent.tsx 仍引用 resolvedTheme，xlsx 预览会随应用主题变色",
  );
  assert.equal(/\bisDark\b/u.test(source), false);
});

test("@extend-ai/react-xlsx 的 isDark 默认值仍是 false", async () => {
  const entryPath = requireFromHere.resolve("@extend-ai/react-xlsx");
  const typings = await readFile(join(dirname(entryPath), "index.d.ts"), "utf8");

  const propsStart = typings.indexOf("interface XlsxViewerProps");
  assert.ok(propsStart >= 0, "没有在 react-xlsx 类型声明里找到 XlsxViewerProps，请同步更新本测试");

  const declarationIndex = typings.indexOf("isDark?: boolean;", propsStart);
  assert.ok(
    declarationIndex > propsStart,
    "XlsxViewerProps 里没有 isDark 声明，请同步更新本测试与规格",
  );

  const docComment = typings.slice(typings.lastIndexOf("/**", declarationIndex), declarationIndex);
  assert.ok(
    docComment.includes("@default false"),
    `react-xlsx 的 isDark 默认值已不是 false，不传 isDark 不再得到浅色表格；当前注释=${docComment}`,
  );
});
