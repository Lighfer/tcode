import assert from "node:assert/strict";
import test from "node:test";
import {
  extractAssistantCodeComments,
  projectAssistantCodeComments,
} from "../src/lib/assistantCodeComment.js";

test("代码评论保留普通双冒号格式与字段校验", () => {
  const content =
    '前文::code-comment{title="修复" body="检查边界" file="src/a.ts" start="2" end="4" priority="2"}后文';
  assert.deepEqual(extractAssistantCodeComments(content), [
    {
      title: "修复",
      body: "检查边界",
      file: "src/a.ts",
      sourceStart: 2,
      sourceEnd: content.indexOf("后文"),
      startLine: 2,
      endLine: 4,
      priority: 2,
    },
  ]);
  assert.equal(
    projectAssistantCodeComments(content, { streaming: false }).visibleText,
    "前文 后文",
  );
  assert.deepEqual(
    extractAssistantCodeComments('::code-comment{title="缺少正文" file="src/a.ts"}'),
    [],
  );
});

test("代码评论兼容中文弯引号参数，不把协议原文漏到正文", () => {
  const content =
    '说明：::code-comment{title=“修复引号” body=‘正文含“引号”’ file=“src/路径.ts” start="1"}结束';
  const [comment] = extractAssistantCodeComments(content);
  assert.ok(comment);
  assert.deepEqual(
    {
      title: comment.title,
      body: comment.body,
      file: comment.file,
      startLine: comment.startLine,
      endLine: comment.endLine,
    },
    {
      title: "修复引号",
      body: "正文含“引号”",
      file: "src/路径.ts",
      startLine: 1,
      endLine: 1,
    },
  );
  assert.equal(
    projectAssistantCodeComments(content, { streaming: false }).visibleText,
    "说明： 结束",
  );
});

test("代码评论兼容单冒号与三冒号格式", () => {
  const content =
    ':code-comment{title="单冒号" body="正文一" file="src/a.ts"}:::code-comment{title="三冒号" body="正文二" file="src/b.ts"}';
  const comments = extractAssistantCodeComments(content);
  assert.deepEqual(
    comments.map(({ title, body, file }) => ({ title, body, file })),
    [
      { title: "单冒号", body: "正文一", file: "src/a.ts" },
      { title: "三冒号", body: "正文二", file: "src/b.ts" },
    ],
  );
  assert.equal(projectAssistantCodeComments(content, { streaming: false }).visibleText, "  ");
});

test("代码块内的代码评论原文不识别且在普通与流式投影中保持原样", () => {
  const directive = '::code-comment{title="示例" body="保留" file="src/a.ts"}';
  const content = [
    "```ts",
    directive,
    "```",
    `行内示例 \`${directive}\` 与 <code>${directive}</code>`,
  ].join("\n");
  assert.deepEqual(extractAssistantCodeComments(content), []);
  assert.equal(projectAssistantCodeComments(content, { streaming: false }).visibleText, content);
  assert.equal(projectAssistantCodeComments(content, { streaming: true }).visibleText, content);
});

test("弯引号跨行未闭合时不会吞掉后续合法代码评论", () => {
  const content =
    '::code-comment{title=“未闭合\n::code-comment{title="后续" body="仍可识别" file="src/b.ts"}';
  const comments = extractAssistantCodeComments(content);
  assert.deepEqual(
    comments.map(({ title, body, file }) => ({ title, body, file })),
    [{ title: "后续", body: "仍可识别", file: "src/b.ts" }],
  );
});
