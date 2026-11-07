import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const CATALOG_SOURCE = join(
  dirname(fileURLToPath(import.meta.url)),
  "../src/v4/featureSuggestedPrompts.ts",
);

/** 已移除的功能；语料里出现这些词意味着推荐会把用户引向不存在的入口。 */
const REMOVED_FEATURE_PATTERN = /闲时任务|闲时|idle task|off-?peak/i;

/**
 * 语料文件引入了 png 资源，无法在 Node 测试里直接导入，所以按条目边界拆分源码文本做核对。
 * 条目格式固定为两空格缩进的 `{ ... },`，与 prettier 输出一致。
 */
async function readCatalogItems(): Promise<{ id: string; mode: string; text: string }[]> {
  const source = await readFile(CATALOG_SOURCE, "utf8");
  const items: { id: string; mode: string; text: string }[] = [];
  let buffer: string[] | null = null;

  for (const line of source.split(/\r?\n/)) {
    if (buffer === null && line === "  {") {
      buffer = [line];
      continue;
    }
    if (buffer !== null) {
      buffer.push(line);
      if (/^ {2}\},?$/.test(line)) {
        const text = buffer.join("\n");
        const id = /id: "([^"]+)"/.exec(text)?.[1];
        const mode = /mode: "([^"]+)"/.exec(text)?.[1];
        assert.ok(id && mode, `语料条目缺少 id 或 mode：${text.slice(0, 80)}`);
        items.push({ id, mode, text });
        buffer = null;
      }
    }
  }
  assert.equal(buffer, null, "语料条目边界不完整");
  return items;
}

test("推荐语料不再引用已移除的闲时任务功能", async () => {
  const items = await readCatalogItems();
  assert.ok(items.length > 20, `应能解析到全部语料条目，实际 ${items.length}`);

  const offenders = items
    .filter((item) => REMOVED_FEATURE_PATTERN.test(item.text))
    .map((item) => item.id);

  assert.deepEqual(offenders, []);
});

test("删减语料后办公与编码两个推荐池仍能凑满一批三条", async () => {
  const items = await readCatalogItems();

  for (const mode of ["office", "coding"]) {
    const count = items.filter((item) => item.mode === mode).length;
    assert.ok(count >= 3, `${mode} 推荐池只有 ${count} 条，不足一批三条`);
  }
});

test("语料条目的 id 唯一", async () => {
  const items = await readCatalogItems();
  const ids = items.map((item) => item.id);

  assert.equal(new Set(ids).size, ids.length);
});
