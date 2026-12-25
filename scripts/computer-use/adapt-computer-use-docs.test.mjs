import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { after, before, test } from "node:test";
import { adaptComputerUseDocument } from "./adapt-computer-use-docs.mjs";
import { extractComputerUseSource } from "./source-archive.mjs";

let skill;
let doc;
let testRoot;

/** 与打包脚本一致：先做品牌与环境变量名替换，再交给适配模块。 */
function brand(content) {
  return content
    .replaceAll("ZCODE_", "TCODE_")
    .replaceAll("zcode-cua-plugin", "computer-use")
    .replaceAll("ZCode", "TCode");
}

before(async () => {
  const parent = resolve(".agent-runtime/tests/computer-use");
  await mkdir(parent, { recursive: true });
  testRoot = await mkdtemp(join(parent, "docs-adaptation-"));
  const sourceRoot = await extractComputerUseSource(join(testRoot, "inputs"));
  const plugin = join(sourceRoot, "computer-use-extracted/packages/zcode-cua-plugin");
  skill = brand(await readFile(join(plugin, "skills/computer-use/SKILL.md"), "utf8"));
  doc = brand(await readFile(join(plugin, "docs/computer-use.md"), "utf8"));
});

// 解包目录由本文件创建，测试结束时清理。
after(async () => {
  await rm(testRoot, { recursive: true, force: true });
});

test("技能与文档的引导语句只信任电脑控制自己的插件根", () => {
  for (const [path, content] of [
    ["skills/computer-use/SKILL.md", skill],
    ["docs/computer-use.md", doc],
  ]) {
    const adapted = adaptComputerUseDocument(path, content);

    assert.ok(adapted.includes("const root = process.env.TCODE_CUA_PLUGIN_ROOT;"), path);
    assert.ok(adapted.includes("if (!root) {"), path);
    assert.ok(adapted.includes("请在 TCode 设置的插件页确认已启用“电脑控制”"), path);
    assert.ok(!adapted.includes("process.env.TCODE_PLUGIN_ROOT"), path);
    assert.ok(!adapted.includes("process.env.CLAUDE_PLUGIN_ROOT"), path);
    // 模型照抄的引导语句仍包含 setupComputerUseRuntime，客户端据此识别电脑控制调用。
    assert.ok(adapted.includes("await setupComputerUseRuntime({ globals: globalThis });"), path);
  }
});

test("补充的 Windows 约束写入技能与文档，且不重复追加", () => {
  const adaptedSkill = adaptComputerUseDocument("skills/computer-use/SKILL.md", skill);
  const adaptedDoc = adaptComputerUseDocument("docs/computer-use.md", doc);

  assert.equal(adaptedSkill.split("## TCode 补充约束（Windows）").length - 1, 1);
  assert.ok(adaptedSkill.includes("不能操作 TCode 自己的窗口"));
  assert.ok(adaptedSkill.includes("覆盖确认时不要选择“是”"));
  assert.equal(adaptedDoc.split("## TCode 在 Windows 上的补充说明").length - 1, 1);
  assert.ok(adaptedDoc.includes("PERMISSION_DENIED"));
  assert.ok(adaptedDoc.includes("精简元数据"));
  assert.ok(adaptedDoc.includes("compact structured metadata is ignored for this step."));
  assert.ok(adaptedDoc.includes("to access the element table."));
  assert.ok(!adaptedSkill.includes("网易云音乐app"));
  assert.ok(adaptedSkill.includes("emit: false"));
  assert.ok(adaptedDoc.includes("连接身份校验在原版中处于临时关闭状态"));
});

test("补充说明如实写明后台输入的前台行为、新增的参数错误码与保留的协议标识", () => {
  const adaptedSkill = adaptComputerUseDocument("skills/computer-use/SKILL.md", skill);
  const adaptedDoc = adaptComputerUseDocument("docs/computer-use.md", doc);

  for (const [name, text] of [
    ["技能", adaptedSkill],
    ["文档", adaptedDoc],
  ]) {
    assert.ok(text.includes("INVALID_ARGUMENT"), `${name}缺少 INVALID_ARGUMENT 说明`);
    assert.ok(text.includes("临时置前"), `${name}缺少后台输入临时置前的说明`);
    for (const word of ["typeText", "pressKey", "paste"]) {
      assert.ok(text.includes(`\`${word}\``), `${name}缺少 ${word}`);
    }
    assert.ok(text.includes("后台 `paste`"), `${name}缺少后台 paste 返回 TIMEOUT 的说明`);
    assert.ok(text.includes("元素索引动作"), `${name}缺少优先使用元素索引动作的建议`);
  }

  // 文档给出实测的置前时长与协议标识的说明；技能只放精炼的约束。
  assert.ok(adaptedDoc.includes("0.4 至 0.6 秒"));
  assert.ok(adaptedDoc.includes("dev.zcode.cua-helper"));
  assert.ok(adaptedDoc.includes("ZCodeComputerUseIPC-1"));
  assert.ok(adaptedDoc.includes('retry` 为 `"never"`'));
});

test("补充说明写明按文字选择只用最近一次观察的文字，以及过期时的做法", () => {
  const adaptedSkill = adaptComputerUseDocument("skills/computer-use/SKILL.md", skill);
  const adaptedDoc = adaptComputerUseDocument("docs/computer-use.md", doc);

  for (const [name, text] of [
    ["技能", adaptedSkill],
    ["文档", adaptedDoc],
  ]) {
    assert.ok(text.includes("`selectText`"), `${name}缺少 selectText`);
    assert.ok(text.includes("`STALE_STATE`"), `${name}缺少 STALE_STATE 说明`);
    assert.ok(text.includes("`await app.elements()`"), `${name}缺少重新观察的做法`);
    assert.ok(text.includes("`{ start, length }`"), `${name}缺少区间形式的说明`);
    assert.ok(
      text.includes("`actionSent` 为 `false`"),
      `${name}缺少确认没有发出的失败不算过期的说明`,
    );
    for (const word of ["setValue", "typeText", "paste", "pressKey"]) {
      assert.ok(text.includes(`\`${word}\``), `${name}缺少 ${word}`);
    }
  }

  // 文档给出完整的重试语义与适用范围；技能只放精炼的约束。
  assert.ok(adaptedDoc.includes('retry` 为 `"reobserve"`'));
  assert.ok(adaptedDoc.includes("不发出选择请求"));
  assert.ok(adaptedDoc.includes("点击等其他动作是否改变文字取决于控件"));
});

test("上游文档的换行风格保持一致，不混入另一种换行", () => {
  for (const [path, content] of [
    ["skills/computer-use/SKILL.md", skill],
    ["docs/computer-use.md", doc],
  ]) {
    const crlfContent = content.replace(/\r?\n/g, "\r\n");
    const crlf = adaptComputerUseDocument(path, crlfContent);
    assert.ok(!crlf.replaceAll("\r\n", "").includes("\n"), `${path} 的 CRLF 文档混入了单独的 LF`);

    const lfContent = content.replace(/\r?\n/g, "\n");
    const lf = adaptComputerUseDocument(path, lfContent);
    assert.ok(!lf.includes("\r"), `${path} 的 LF 文档混入了 CR`);
  }
});

test("无关文件原样返回，上游引导语句变化时直接失败", () => {
  assert.equal(adaptComputerUseDocument("docs/other.md", "内容"), "内容");
  assert.throws(
    () => adaptComputerUseDocument("docs/computer-use.md", "没有引导语句的文档"),
    /引导语句应当唯一出现，实际 0 次/u,
  );
});
