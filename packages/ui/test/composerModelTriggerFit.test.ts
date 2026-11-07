import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const SOURCE_DIR = join(dirname(fileURLToPath(import.meta.url)), "../src");
const FIT_HOOK_SOURCE = join(SOURCE_DIR, "prompt-editor/useComposerToolbarFit.ts");
const TOOLBAR_SOURCE = join(SOURCE_DIR, "v4/composer/V4ComposerToolbar.tsx");

/** 自适应逻辑写给模型触发器的最大宽度变量；只写不读时，长模型名不会被截断。 */
const MODEL_MAX_WIDTH_VARIABLE = "--composer-model-max-width";

test("工具条自适应写入的模型最大宽度变量必须被模型触发器作为 max-width 消费", async () => {
  const fitSource = await readFile(FIT_HOOK_SOURCE, "utf8");
  const toolbarSource = await readFile(TOOLBAR_SOURCE, "utf8");

  // 前提：自适应逻辑仍在写这个变量，变量改名时本测试要随之更新，不能静默放过。
  assert.ok(
    fitSource.includes(`setProperty("${MODEL_MAX_WIDTH_VARIABLE}"`),
    `useComposerToolbarFit 没有写入 ${MODEL_MAX_WIDTH_VARIABLE}，请同步更新本测试与规格`,
  );

  const triggerClassName = toolbarSource.match(/\btriggerClassName="([^"]*)"/)?.[1];
  assert.ok(triggerClassName, "V4ComposerToolbar 没有找到模型触发器的 triggerClassName");

  const consumesVariable = triggerClassName
    .split(/\s+/)
    .some(
      (token) =>
        token === `max-w-(${MODEL_MAX_WIDTH_VARIABLE})` ||
        token.startsWith(`max-w-[var(${MODEL_MAX_WIDTH_VARIABLE}`),
    );
  assert.ok(
    consumesVariable,
    `模型触发器没有以 max-width 消费 ${MODEL_MAX_WIDTH_VARIABLE}，窄输入框里长模型名会盖住增强提示词与设置图标；当前 triggerClassName=${triggerClassName}`,
  );
});
