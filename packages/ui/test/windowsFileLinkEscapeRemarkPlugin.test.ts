import assert from "node:assert/strict";
import { describe, it } from "node:test";
import remarkParse from "remark-parse";
import { unified } from "unified";
import { windowsFileLinkEscapeRemarkPlugin } from "../src/lib/windowsFileLinkEscapeRemarkPlugin.js";

// 回归：助手正文里没有加反引号的 Windows 路径含“\.”（如 \.agent-runtime、\.git）时，
// remark 解析期把“\.”当成标点转义吃掉，聊天与分享落地页显示 `tcode.agent-runtime`，
// 磁盘上的真实路径却带反斜杠。
interface MarkdownTestNode {
  type: string;
  value?: string;
  url?: string;
  children?: MarkdownTestNode[];
}

function parseWithPlugin(source: string): MarkdownTestNode {
  const processor = unified().use(remarkParse).use(windowsFileLinkEscapeRemarkPlugin);
  return processor.runSync(processor.parse(source), source) as MarkdownTestNode;
}

function parseWithoutPlugin(source: string): MarkdownTestNode {
  const processor = unified().use(remarkParse);
  return processor.runSync(processor.parse(source), source) as MarkdownTestNode;
}

function collect(node: MarkdownTestNode, type: string): MarkdownTestNode[] {
  const own = node.type === type ? [node] : [];
  return [...own, ...(node.children ?? []).flatMap((child) => collect(child, type))];
}

function plainText(node: MarkdownTestNode): string {
  return collect(node, "text")
    .map((text) => text.value ?? "")
    .join("");
}

const REAL_PATH =
  "c:\\Users\\WorkStation\\Projects\\FullStack\\tcode\\.agent-runtime\\functional-0.0.18\\ws-demo\\share-artifact-demo.md";

describe("正文里的 Windows 路径保留反斜杠", () => {
  it("没有插件时“\\.”前的反斜杠确实被吞掉（问题复现）", () => {
    const text = plainText(parseWithoutPlugin(`已写入 ${REAL_PATH} 文件。`));

    assert.ok(text.includes("tcode.agent-runtime"), text);
  });

  it("路径含“\\.”时按原样显示", () => {
    const text = plainText(parseWithPlugin(`已写入 ${REAL_PATH} 文件。`));

    assert.equal(text, `已写入 ${REAL_PATH} 文件。`);
  });

  it("同一段文字里路径之外的转义照常解析", () => {
    const text = plainText(parseWithPlugin("星号 \\*不是强调\\* 位于 C:\\a\\.b\\c.txt 里"));

    assert.equal(text, "星号 *不是强调* 位于 C:\\a\\.b\\c.txt 里");
  });

  it("盘符路径之后的普通转义仍然解析", () => {
    const text = plainText(parseWithPlugin("路径 D:\\proj\\.git\\config 之后 \\# 不是标题"));

    assert.equal(text, "路径 D:\\proj\\.git\\config 之后 # 不是标题");
  });

  it("行内代码里的路径本来就不转义，保持不变", () => {
    const tree = parseWithPlugin("用 `C:\\proj\\.git\\config` 查看");

    assert.deepEqual(
      collect(tree, "inlineCode").map((node) => node.value),
      ["C:\\proj\\.git\\config"],
    );
  });

  it("没有盘符的相对路径不处理，沿用标准解析结果", () => {
    const source = "相对路径 ..\\.git\\config 之后";

    assert.equal(plainText(parseWithPlugin(source)), plainText(parseWithoutPlugin(source)));
  });

  it("含实体引用时原文与解析结果无法一一对应，保持标准解析结果", () => {
    const source = "C:\\x\\.y &amp; z";

    assert.equal(plainText(parseWithPlugin(source)), plainText(parseWithoutPlugin(source)));
  });

  it("路径里用两个反斜杠写出的分隔符仍按标准折叠成一个", () => {
    const text = plainText(parseWithPlugin("C:\\\\Users\\\\x\\\\.git 在这里"));

    assert.equal(text, "C:\\Users\\x\\.git 在这里");
  });

  it("路径中的反斜杠本来就不被吞时不改动", () => {
    const source = "C:\\Users\\WorkStation\\notes.md";

    assert.equal(plainText(parseWithPlugin(source)), source);
  });
});

describe("链接目标里的 Windows 路径（既有行为）", () => {
  it("还原被转义吞掉的反斜杠", () => {
    const tree = parseWithPlugin("[图片](C:\\Users\\dev\\.tcode\\a.png)");

    assert.deepEqual(
      collect(tree, "link").map((node) => node.url),
      ["C:\\Users\\dev\\.tcode\\a.png"],
    );
  });
});
