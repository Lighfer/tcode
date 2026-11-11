import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { createAutoRefreshGate } from "../src/lib/autoRefresh.js";

const SRC_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "src");

async function sourceFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map(async (entry) => {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) return sourceFiles(path);
      return /\.tsx?$/u.test(entry.name) ? [path] : [];
    }),
  );
  return nested.flat();
}

describe("自动刷新闸门", () => {
  it("页面可见且上一次请求已返回时，每一轮都发起刷新", () => {
    const gate = createAutoRefreshGate();

    assert.equal(gate.tick({ hidden: false, busy: false }), true);
    assert.equal(gate.tick({ hidden: false, busy: false }), true);
  });

  it("上一次请求还没返回时跳过这一轮：Hub 变慢时请求不会按间隔叠加", () => {
    const gate = createAutoRefreshGate();

    assert.equal(gate.tick({ hidden: false, busy: true }), false);
    assert.equal(gate.tick({ hidden: false, busy: true }), false);
    assert.equal(gate.tick({ hidden: false, busy: false }), true);
  });

  it("请求在途时被跳过的轮次不算错过：重新可见时不会因此补刷新", () => {
    const gate = createAutoRefreshGate();

    assert.equal(gate.tick({ hidden: false, busy: true }), false);
    assert.equal(gate.becameVisible({ busy: false }), false);
  });

  it("页面隐藏时不发起刷新，重新可见时补一次，并且只补一次", () => {
    const gate = createAutoRefreshGate();

    assert.equal(gate.tick({ hidden: true, busy: false }), false);
    assert.equal(gate.tick({ hidden: true, busy: false }), false);
    assert.equal(gate.tick({ hidden: true, busy: false }), false);
    assert.equal(gate.becameVisible({ busy: false }), true);
    assert.equal(gate.becameVisible({ busy: false }), false);
  });

  it("隐藏期间一轮都没有错过（隐藏时间短于刷新间隔），重新可见时不额外刷新", () => {
    const gate = createAutoRefreshGate();

    assert.equal(gate.becameVisible({ busy: false }), false);
  });

  it("重新可见时上一次请求仍在途：不叠加请求，并且清除错过标记", () => {
    const gate = createAutoRefreshGate();

    assert.equal(gate.tick({ hidden: true, busy: false }), false);
    assert.equal(gate.becameVisible({ busy: true }), false);
    assert.equal(gate.becameVisible({ busy: false }), false);
  });

  it("补刷新之后恢复按间隔刷新", () => {
    const gate = createAutoRefreshGate();

    assert.equal(gate.tick({ hidden: true, busy: false }), false);
    assert.equal(gate.becameVisible({ busy: false }), true);
    assert.equal(gate.tick({ hidden: false, busy: false }), true);
  });

  it("每个闸门各自记录错过的轮次，互不影响", () => {
    const first = createAutoRefreshGate();
    const second = createAutoRefreshGate();

    assert.equal(first.tick({ hidden: true, busy: false }), false);
    assert.equal(second.becameVisible({ busy: false }), false);
    assert.equal(first.becameVisible({ busy: false }), true);
  });
});

describe("自动刷新接入", () => {
  it("定时刷新只经由 useAutoRefresh：页面与其他 hook 不直接调用 useInterval", async () => {
    const offenders: string[] = [];
    for (const file of await sourceFiles(SRC_DIR)) {
      const relativePath = relative(SRC_DIR, file).replaceAll("\\", "/");
      if (relativePath === "hooks/useAutoRefresh.ts" || relativePath === "hooks/useInterval.ts") {
        continue;
      }
      if (/\buseInterval\s*\(/u.test(await readFile(file, "utf8"))) offenders.push(relativePath);
    }

    assert.deepEqual(offenders, [], "这些文件绕过了自动刷新闸门");
  });

  it("setInterval 只出现在 useInterval 与人名读取两处，后者同样经过闸门", async () => {
    const holders: string[] = [];
    for (const file of await sourceFiles(SRC_DIR)) {
      if (/\bsetInterval\s*\(/u.test(await readFile(file, "utf8"))) {
        holders.push(relative(SRC_DIR, file).replaceAll("\\", "/"));
      }
    }

    assert.deepEqual(holders.sort(), ["hooks/useInterval.ts", "hooks/useIpUsers.ts"]);
    const ipUsers = await readFile(join(SRC_DIR, "hooks", "useIpUsers.ts"), "utf8");
    assert.match(ipUsers, /createAutoRefreshGate\(\)/u);
    assert.match(ipUsers, /gate\.tick\(\{\s*hidden: document\.hidden,\s*busy: refreshing\s*\}\)/u);
  });

  it("需要自动刷新的页面都使用 useAutoRefresh，并把请求中状态传给闸门", async () => {
    const expectations: Array<[string, RegExp]> = [
      [
        "pages/usage/UsagePage.tsx",
        /useAutoRefresh\(state\.reload, REFRESH_INTERVAL_MS, state\.loading\)/u,
      ],
      [
        "pages/messages/MessagesPage.tsx",
        /useAutoRefresh\(state\.reload, REFRESH_INTERVAL_MS, state\.loading\)/u,
      ],
      [
        "pages/terminals/TerminalsPage.tsx",
        /useAutoRefresh\(state\.reload, REFRESH_INTERVAL_MS, state\.loading\)/u,
      ],
      [
        "pages/skills/SkillsPage.tsx",
        /useAutoRefresh\(\s*state\.reload,\s*preparing \? PREPARING_POLL_MS : undefined,\s*state\.loading,?\s*\)/u,
      ],
      [
        "hooks/useOverviewData.ts",
        /useAutoRefresh\(refreshIdleBlocks, REFRESH_INTERVAL_MS, allBlocksLoading\)/u,
      ],
    ];

    for (const [file, pattern] of expectations) {
      const text = await readFile(join(SRC_DIR, file), "utf8");
      assert.match(text, pattern, `${file} 没有按约定接入自动刷新闸门`);
    }
  });
});
