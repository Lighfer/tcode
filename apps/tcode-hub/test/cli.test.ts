import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { CliUsageError } from "../src/cli/command.js";
import { runCliCommand } from "../src/cli/index.js";
import { openDatabase } from "../src/store/database.js";
import { createTestHub, type TestHub } from "./helpers.js";

describe("管理命令", () => {
  let testHub: TestHub;
  let output: string[];

  beforeEach(async () => {
    testHub = await createTestHub();
    output = [];
    mock.method(console, "log", (...lines: unknown[]) => {
      output.push(lines.join(" "));
    });
  });

  afterEach(async () => {
    mock.restoreAll();
    await testHub.dispose();
  });

  it("config set / get / unset 读写客户端配置覆盖项", async () => {
    await runCliCommand(
      "config",
      ["set", "desktopContextPrompt", '{"enabled":false}'],
      testHub.hub,
    );
    await runCliCommand("config", ["get", "desktopContextPrompt"], testHub.hub);
    assert.deepEqual(JSON.parse(output.at(-1) ?? ""), { enabled: false });

    await runCliCommand("config", ["unset", "desktopContextPrompt"], testHub.hub);
    await runCliCommand("config", ["get"], testHub.hub);
    assert.deepEqual(JSON.parse(output.at(-1) ?? ""), {});
  });

  it("config set 拒绝非 JSON 的值并给出用法错误", async () => {
    await assert.rejects(
      runCliCommand("config", ["set", "k", "not-json"], testHub.hub),
      (error) => error instanceof CliUsageError && /合法 JSON/.test(error.message),
    );
  });

  it("scenes import 接受官方接口响应，export 可原样导回", async () => {
    const source = join(testHub.root, "scenes.json");
    await writeFile(
      source,
      JSON.stringify({
        code: 0,
        msg: "ok",
        data: [{ namespace: "n", scene: "s", options: { x: { id: "x" } } }],
      }),
    );
    await runCliCommand("scenes", ["import", source], testHub.hub);
    assert.match(output.at(-1) ?? "", /已导入 1 个场景模板/);

    const target = join(testHub.root, "exported.json");
    await runCliCommand("scenes", ["export", target], testHub.hub);
    const exported = JSON.parse(await readFile(target, "utf8")) as Array<{ scene: string }>;
    assert.equal(exported[0]?.scene, "s");
  });

  it("未知命令与缺少参数都抛出用法错误", async () => {
    await assert.rejects(runCliCommand("nope", [], testHub.hub), CliUsageError);
    await assert.rejects(runCliCommand("scenes", [], testHub.hub), CliUsageError);
  });

  it("doctor 汇总数据库版本与发布状态", async () => {
    await runCliCommand("doctor", [], testHub.hub);
    assert.match(output.join("\n"), /结构版本 \d+/);
    assert.match(output.join("\n"), /推荐模型配置数量: 0/);
    assert.match(output.join("\n"), /内置模型目录: 未发布/);
  });
});

describe("数据库迁移", () => {
  it("重复打开不会重复迁移，并拒绝更高版本的数据库", async () => {
    const testHub = await createTestHub();
    try {
      const path = testHub.hub.paths.database;
      testHub.hub.db.close();
      const reopened = openDatabase(path);
      const version = reopened.prepare("PRAGMA user_version").get() as { user_version: number };
      assert.ok(version.user_version >= 1);
      reopened.exec("PRAGMA user_version = 9999");
      reopened.close();
      assert.throws(() => openDatabase(path), /高于当前程序支持的版本/);
    } finally {
      await testHub.dispose();
    }
  });
});
