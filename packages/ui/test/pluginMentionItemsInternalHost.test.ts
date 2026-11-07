import assert from "node:assert/strict";
import test from "node:test";
import type { TCodePluginReferenceCatalogEntry } from "@tcode/shared";
import { mapPluginCatalogToMentionItems } from "../src/mentions/providers/pluginMentionItems.js";

const LABELS = { conflictReason: "与其他插件重名" };

function createEntry(
  overrides: Partial<TCodePluginReferenceCatalogEntry> &
    Pick<TCodePluginReferenceCatalogEntry, "pluginId" | "name" | "marketplace">,
): TCodePluginReferenceCatalogEntry {
  return {
    enabled: true,
    conflictingPluginIds: [],
    skillQualifiedNames: [],
    mcpServerNames: [],
    subagentNames: [],
    ...overrides,
  };
}

const INTERNAL_HOST = createEntry({
  pluginId: "node-repl-host@tcode-plugins-official",
  name: "node-repl-host",
  marketplace: "tcode-plugins-official",
  description: "Not user-facing: it carries no skill and appears in no marketplace.",
});

const BROWSER_USE = createEntry({
  pluginId: "browser-use@tcode-plugins-official",
  name: "browser-use",
  marketplace: "tcode-plugins-official",
});

test("输入框 @ 与「+」菜单的插件候选不包含内部运行宿主", () => {
  const items = mapPluginCatalogToMentionItems([INTERNAL_HOST, BROWSER_USE], LABELS, "zh-CN");

  assert.deepEqual(
    items.map((item) => item.value),
    ["browser-use@tcode-plugins-official"],
  );
});

test("个人来源里同名的 node-repl-host 属于普通插件，继续出现在候选里", () => {
  const personal = createEntry({
    pluginId: "node-repl-host@my-source",
    name: "node-repl-host",
    marketplace: "my-source",
  });

  const items = mapPluginCatalogToMentionItems([INTERNAL_HOST, personal], LABELS, "zh-CN");

  assert.deepEqual(
    items.map((item) => item.value),
    ["node-repl-host@my-source"],
  );
});

test("混合场景下只剔除内部宿主，disabled 仍被排除、重名冲突仍保持可见但禁选", () => {
  const conflicted = createEntry({
    pluginId: "dup@my-source",
    name: "dup",
    marketplace: "my-source",
    conflictingPluginIds: ["dup@other-source"],
  });
  const disabled = createEntry({
    pluginId: "off@my-source",
    name: "off",
    marketplace: "my-source",
    enabled: false,
  });

  const items = mapPluginCatalogToMentionItems(
    [INTERNAL_HOST, conflicted, disabled, BROWSER_USE],
    LABELS,
    "en-US",
  );

  assert.deepEqual(
    items.map((item) => item.value),
    ["dup@my-source", "browser-use@tcode-plugins-official"],
  );
  assert.equal(items[0]?.disabled, true);
  assert.equal(items[0]?.disabledReason, LABELS.conflictReason);
});
