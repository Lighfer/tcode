import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const SOURCE_DIR = join(dirname(fileURLToPath(import.meta.url)), "../src");
const SIDEBAR_DIR = join(SOURCE_DIR, "project-sidebar");

/** Radix 按触发器位置与碰撞结果算出的菜单可用高度变量。 */
const AVAILABLE_HEIGHT_VARIABLE = "--radix-dropdown-menu-content-available-height";

test("基础菜单以可用高度变量限制最大高度，项目选择菜单覆盖时才有可继承的约束", async () => {
  const baseSource = await readFile(join(SOURCE_DIR, "components/ui/dropdown-menu.tsx"), "utf8");

  assert.ok(
    baseSource.includes(`max-h-(${AVAILABLE_HEIGHT_VARIABLE})`),
    `基础 DropdownMenuContent 不再以 ${AVAILABLE_HEIGHT_VARIABLE} 限制最大高度，请同步更新本测试与项目界面契约`,
  );
});

test("项目选择菜单的最大高度同时受 28rem 与 Radix 可用高度约束，矮窗口下不越出窗口", async () => {
  const source = await readFile(join(SIDEBAR_DIR, "ProjectDraftMenu.tsx"), "utf8");

  const contentClassName = source.match(/<DropdownMenuContent\s[^>]*?className="([^"]*)"/su)?.[1];
  assert.ok(contentClassName, "ProjectDraftMenu 没有找到 DropdownMenuContent 的 className");

  const maxHeightTokens = contentClassName
    .split(/\s+/)
    .filter((token) => token.startsWith("max-h-"));
  assert.deepEqual(
    maxHeightTokens,
    [`max-h-[min(28rem,var(${AVAILABLE_HEIGHT_VARIABLE}))]`],
    `项目选择菜单必须只有一个 max-h，且同时约束 28rem 与 ${AVAILABLE_HEIGHT_VARIABLE}；当前 className=${contentClassName}`,
  );
});

test("项目节点把会话初始条数设为 3，列表组件默认与步长仍为 20", async () => {
  const nodeSource = await readFile(join(SIDEBAR_DIR, "ProjectNode.tsx"), "utf8");
  const listSource = await readFile(join(SIDEBAR_DIR, "ProjectTaskList.tsx"), "utf8");

  assert.ok(
    nodeSource.includes("initialVisibleCount={PROJECT_NODE_INITIAL_TASK_COUNT}"),
    "ProjectNode 没有把 PROJECT_NODE_INITIAL_TASK_COUNT 传给 ProjectTaskList，项目展开后会按 20 条显示",
  );
  assert.ok(
    listSource.includes("initialVisibleCount = PROJECT_TASK_PAGE_SIZE"),
    "ProjectTaskList 的 initialVisibleCount 默认值必须是 PROJECT_TASK_PAGE_SIZE，未分类与未读分区依赖它保持 20 条",
  );
  assert.ok(
    listSource.includes("setLimit((count) => count + PROJECT_TASK_PAGE_SIZE)"),
    "“显示更多”必须按 PROJECT_TASK_PAGE_SIZE 追加",
  );
});

test("未分类与未读分区不传初始条数，继续每次显示 20 条", async () => {
  const unclassifiedSource = await readFile(
    join(SIDEBAR_DIR, "ProjectUnclassifiedTasksSection.tsx"),
    "utf8",
  );
  const unreadSource = await readFile(join(SIDEBAR_DIR, "ProjectUnreadTasksSection.tsx"), "utf8");

  assert.equal(unclassifiedSource.includes("initialVisibleCount"), false);
  assert.equal(unreadSource.includes("initialVisibleCount"), false);
});
