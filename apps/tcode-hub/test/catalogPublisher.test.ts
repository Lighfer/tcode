import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import {
  CatalogError,
  describePublishedRelease,
  publishBuiltinRelease,
  removePublishedRelease,
} from "../src/catalog/builtinRelease.js";
import { runCliCommand } from "../src/cli/index.js";
import { CliOperationError, CliUsageError } from "../src/cli/command.js";
import {
  BUNDLED_RELEASE_FILE,
  INTRANET_TEMPLATE_ID,
  loadBundledRelease,
  releaseWithIntranetTemplate,
} from "./catalogFixtures.js";
import { createTestHub, type TestHub } from "./helpers.js";

describe("内置模型目录发布", () => {
  let testHub: TestHub;

  beforeEach(async () => {
    testHub = await createTestHub();
  });

  afterEach(async () => {
    await testHub.dispose();
  });

  const publish = async (release: unknown) =>
    publishBuiltinRelease(testHub.hub.paths, JSON.stringify(release));

  it("发布客户端内置基线目录：写入规范化文件并可回读概况", async () => {
    const baseline = await loadBundledRelease();
    const result = await publish(baseline);
    assert.deepEqual(result, {
      outcome: "published",
      revision: baseline.revision,
      previousRevision: null,
    });

    const state = await describePublishedRelease(testHub.hub.paths);
    assert.equal(state.kind, "published");
    if (state.kind !== "published") return;
    assert.equal(state.catalog.revision, baseline.revision);
    assert.equal(
      state.catalog.templates.length,
      baseline.config.providerConfigRules.templateRules.length,
    );
    assert.deepEqual(state.catalog.templates[0], { id: "moonshot-kimi", name: "Kimi" });
    assert.ok(state.catalog.modelRuleCount > 0);
    assert.equal(existsSync(`${testHub.hub.paths.builtinReleaseFile}.tmp`), false);
  });

  it("发布的文件能被客户端解码规则再次解码，且保持相同 revision", async () => {
    const release = await releaseWithIntranetTemplate(100);
    await publish(release);
    const published = JSON.parse(
      await readFile(testHub.hub.paths.builtinReleaseFile, "utf8"),
    ) as typeof release;
    assert.equal(published.revision, 100);
    assert.ok(
      published.config.providerConfigRules.templateRules.some(
        (rule) => (rule as { templateId: string }).templateId === INTRANET_TEMPLATE_ID,
      ),
    );
    assert.equal((await publish(published)).outcome, "unchanged");
  });

  it("revision 更高则替换，相同内容重复发布不改动，回退与同号异内容被拒绝", async () => {
    const first = await releaseWithIntranetTemplate(50);
    await publish(first);
    assert.equal((await publish(first)).outcome, "unchanged");

    const second = await releaseWithIntranetTemplate(51, "http://other.internal.example:9000/v1");
    assert.deepEqual(await publish(second), {
      outcome: "published",
      revision: 51,
      previousRevision: 50,
    });

    await assert.rejects(
      publish(first),
      (error) => error instanceof CatalogError && /低于已发布的 51/.test(error.message),
    );
    const sameRevisionDifferent = await releaseWithIntranetTemplate(
      51,
      "http://third.internal.example:9000/v1",
    );
    await assert.rejects(
      publish(sameRevisionDifferent),
      (error) =>
        error instanceof CatalogError && /revision 51 已发布且内容不同/.test(error.message),
    );
    const state = await describePublishedRelease(testHub.hub.paths);
    assert.equal(state.kind === "published" && state.catalog.revision, 51);
  });

  it("非 JSON、结构不符或字段缺失的文件被拒绝，并指出出错的字段路径", async () => {
    await assert.rejects(
      publishBuiltinRelease(testHub.hub.paths, "{oops"),
      (error) => error instanceof CatalogError && /不是合法 JSON/.test(error.message),
    );
    await assert.rejects(
      publish({ schemaVersion: 2, revision: 1, config: {} }),
      (error) => error instanceof CatalogError && /不符合内置模型目录格式/.test(error.message),
    );
    const broken = await releaseWithIntranetTemplate(60);
    (
      broken.config.providerConfigRules.templateRules.at(-1) as { config: { api: unknown } }
    ).config.api = {
      type: "openai-chat-completions",
      baseUrl: "not-a-url",
    };
    await assert.rejects(
      publish(broken),
      (error) =>
        error instanceof CatalogError &&
        /templateRules\.\d+\.config\.api\.baseUrl/.test(error.message),
    );
    assert.equal(existsSync(testHub.hub.paths.builtinReleaseFile), false);
  });

  it("客户端已下线的内置 Provider 出现在目录中时被拒绝", async () => {
    const release = await releaseWithIntranetTemplate(65);
    release.config.providerConfigRules.providerRules.push({
      providerId: "builtin:zapi",
      config: {
        group: "zai-family",
        access: { type: "api-key" },
        api: { type: "openai-chat-completions", baseUrl: "https://api.example.com/v1" },
      },
    });
    await assert.rejects(
      publish(release),
      (error) =>
        error instanceof CatalogError && /已退出的 Provider: builtin:zapi/.test(error.message),
    );
    assert.equal(existsSync(testHub.hub.paths.builtinReleaseFile), false);
  });

  it("已发布文件被手工改坏时，概况标记为无法解析，新发布可直接覆盖修复", async () => {
    await mkdir(dirname(testHub.hub.paths.builtinReleaseFile), { recursive: true });
    await writeFile(testHub.hub.paths.builtinReleaseFile, "{broken", "utf8");
    const state = await describePublishedRelease(testHub.hub.paths);
    assert.equal(state.kind, "invalid");

    const result = await publish(await releaseWithIntranetTemplate(70));
    assert.deepEqual(result, { outcome: "published", revision: 70, previousRevision: null });
  });

  it("取消发布删除文件，重复取消返回未发布", async () => {
    await publish(await releaseWithIntranetTemplate(80));
    assert.equal(await removePublishedRelease(testHub.hub.paths), true);
    assert.equal(existsSync(testHub.hub.paths.builtinReleaseFile), false);
    assert.equal(await removePublishedRelease(testHub.hub.paths), false);
    assert.deepEqual(await describePublishedRelease(testHub.hub.paths), { kind: "missing" });
  });

  it("客户端配置接口在发布后下发下载地址，取消发布后不再下发", async () => {
    const configsUrl = "http://hub.internal.example:51234/api/v1/client/configs";
    const readUrl = async () => {
      const response = await testHub.app.request(configsUrl);
      const body = (await response.json()) as {
        data: { configs: { builtin_provider_config_json?: string } };
      };
      return body.data.configs.builtin_provider_config_json;
    };

    assert.equal(await readUrl(), undefined);
    await publish(await releaseWithIntranetTemplate(90));
    assert.equal(await readUrl(), "http://hub.internal.example:51234/zcode/builtin/release.json");
    const served = await testHub.app.request(
      "http://hub.internal.example:51234/zcode/builtin/release.json",
    );
    assert.equal(served.status, 200);
    assert.equal(((await served.json()) as { revision: number }).revision, 90);

    await removePublishedRelease(testHub.hub.paths);
    assert.equal(await readUrl(), undefined);
  });

  describe("管理命令 catalog", () => {
    let output: string[];

    beforeEach(() => {
      output = [];
      mock.method(console, "log", (...lines: unknown[]) => {
        output.push(lines.join(" "));
      });
    });

    afterEach(() => {
      mock.restoreAll();
    });

    it("publish / show / remove 完整流程，doctor 同步显示发布状态", async () => {
      await runCliCommand("catalog", ["show"], testHub.hub);
      assert.match(output.at(-1) ?? "", /尚未发布内置模型目录/);

      const file = join(testHub.root, "release.json");
      await writeFile(file, JSON.stringify(await releaseWithIntranetTemplate(120)));
      await runCliCommand("catalog", ["publish", file], testHub.hub);
      assert.match(output.at(-1) ?? "", /已发布内置模型目录 revision 120（此前未发布）/);
      await runCliCommand("catalog", ["publish", file], testHub.hub);
      assert.match(output.at(-1) ?? "", /已发布且内容一致，无需更新/);

      await runCliCommand("catalog", ["show"], testHub.hub);
      const shown = output.at(-1) ?? "";
      assert.match(shown, /revision 120/);
      assert.match(shown, new RegExp(`${INTRANET_TEMPLATE_ID}\\(内网模型\\)`));
      assert.match(shown, /固定 Provider \(0\): 无/);

      await runCliCommand("doctor", [], testHub.hub);
      assert.match(output.join("\n"), /内置模型目录: 已发布 \(revision 120\)/);

      await runCliCommand("catalog", ["remove"], testHub.hub);
      assert.equal(output.at(-1), "已取消发布内置模型目录");
      await runCliCommand("catalog", ["remove"], testHub.hub);
      assert.match(output.at(-1) ?? "", /无需取消/);
    });

    it("校验失败与文件不可读以操作失败报告，缺参与未知子命令以用法错误报告", async () => {
      await assert.rejects(
        runCliCommand("catalog", ["publish", join(testHub.root, "missing.json")], testHub.hub),
        (error) => error instanceof CliOperationError && /无法读取文件/.test(error.message),
      );
      const file = join(testHub.root, "bad.json");
      await writeFile(file, JSON.stringify({ schemaVersion: 1, revision: 1 }));
      await assert.rejects(
        runCliCommand("catalog", ["publish", file], testHub.hub),
        (error) =>
          error instanceof CliOperationError && /不符合内置模型目录格式/.test(error.message),
      );
      await assert.rejects(runCliCommand("catalog", [], testHub.hub), CliUsageError);
      await assert.rejects(runCliCommand("catalog", ["publish"], testHub.hub), CliUsageError);
      await assert.rejects(runCliCommand("catalog", ["nope"], testHub.hub), CliUsageError);
    });

    it("基线目录文件本身可以直接发布", async () => {
      await runCliCommand("catalog", ["publish", BUNDLED_RELEASE_FILE], testHub.hub);
      assert.match(output.at(-1) ?? "", /已发布内置模型目录 revision \d+/);
    });
  });
});
