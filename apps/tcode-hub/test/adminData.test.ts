import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { callAdmin, createAdminTestHub, HUB_ORIGIN } from "./adminFixtures.js";
import { INTRANET_TEMPLATE_ID, releaseWithIntranetTemplate } from "./catalogFixtures.js";
import type { TestHub } from "./helpers.js";
import { buildZip, pluginManifestEntry } from "./zipFixtures.js";

const MEGABYTE = 1024 * 1024;

describe("概览", () => {
  let testHub: TestHub;

  beforeEach(async () => {
    testHub = await createAdminTestHub();
  });

  afterEach(async () => {
    await testHub.dispose();
  });

  it("汇总数据目录、数据库版本、内容数量与发布状态", async () => {
    await writeFile(join(testHub.hub.paths.staticDir, "latest.yml"), "version: 1\n");
    await writeFile(join(testHub.hub.paths.staticDir, "notes.txt"), "x");
    testHub.hub.clientConfigs.set("dynamicWorkflow", { mode: "disabled" });

    const result = await callAdmin<{
      dataDir: string;
      staticDir: string;
      database: { path: string; schemaVersion: number };
      runtime: { nodeVersion: string; uptimeSeconds: number };
      counts: Record<string, number>;
      catalog: { kind: string };
      updateMetadataFiles: string[];
      landingPageDeployed: boolean;
      adminPageDeployed: boolean;
      publicUrl: string | null;
    }>(testHub, "GET", "/overview");

    assert.equal(result.status, 200);
    const { data } = result.body;
    assert.equal(data.dataDir, testHub.hub.config.dataDir);
    assert.equal(data.staticDir, testHub.hub.paths.staticDir);
    assert.equal(data.database.path, testHub.hub.paths.database);
    assert.ok(data.database.schemaVersion >= 4);
    assert.equal(data.runtime.nodeVersion, process.version);
    assert.ok(data.runtime.uptimeSeconds >= 0);
    assert.deepEqual(data.counts, {
      scenes: 0,
      providerPresets: 0,
      plugins: 0,
      shares: 0,
      configOverrides: 1,
    });
    assert.equal(data.catalog.kind, "missing");
    assert.deepEqual(data.updateMetadataFiles, ["latest.yml"]);
    assert.equal(data.landingPageDeployed, false);
    assert.equal(data.adminPageDeployed, false);
    assert.equal(data.publicUrl, null);
  });
});

describe("客户端配置", () => {
  let testHub: TestHub;

  beforeEach(async () => {
    testHub = await createAdminTestHub();
  });

  afterEach(async () => {
    await testHub.dispose();
  });

  const publicConfigs = async (): Promise<Record<string, unknown>> => {
    const response = await testHub.app.request(`${HUB_ORIGIN}/api/v1/client/configs`);
    return ((await response.json()) as { data: { configs: Record<string, unknown> } }).data.configs;
  };

  it("返回内置默认值与管理员覆盖项", async () => {
    const result = await callAdmin<{
      defaults: Record<string, unknown>;
      overrides: Record<string, unknown>;
    }>(testHub, "GET", "/config");
    assert.deepEqual(result.body.data.defaults.desktopContextPrompt, {
      enabled: true,
      config_version: "hub",
    });
    assert.deepEqual(result.body.data.overrides, {});
  });

  it("写入覆盖项后客户端接口立即体现，移除后恢复默认值", async () => {
    const set = await callAdmin<{ overrides: Record<string, unknown> }>(
      testHub,
      "PUT",
      "/config/desktopContextPrompt",
      { json: { value: { enabled: false, config_version: "admin" } } },
    );
    assert.equal(set.status, 200);
    assert.deepEqual(set.body.data.overrides.desktopContextPrompt, {
      enabled: false,
      config_version: "admin",
    });
    assert.deepEqual((await publicConfigs()).desktopContextPrompt, {
      enabled: false,
      config_version: "admin",
    });

    const removed = await callAdmin(testHub, "DELETE", "/config/desktopContextPrompt");
    assert.equal(removed.status, 200);
    assert.deepEqual((await publicConfigs()).desktopContextPrompt, {
      enabled: true,
      config_version: "hub",
    });
  });

  it("与 CLI 共用存储：管理台写入的覆盖项 config get 可见", async () => {
    await callAdmin(testHub, "PUT", "/config/dynamicWorkflow", { json: { value: { mode: "x" } } });
    assert.deepEqual(testHub.hub.clientConfigs.overrides(), { dynamicWorkflow: { mode: "x" } });
  });

  it("非法键、缺少 value 与非法 JSON 返回 400", async () => {
    for (const key of ["1abc", "has space", "a".repeat(129)]) {
      const result = await callAdmin(testHub, "PUT", `/config/${encodeURIComponent(key)}`, {
        json: { value: 1 },
      });
      assert.equal(result.status, 400, key);
    }
    assert.equal((await callAdmin(testHub, "PUT", "/config/ok", { json: {} })).status, 400);
    assert.equal(
      (
        await callAdmin(testHub, "PUT", "/config/ok", {
          body: "{not-json",
          headers: { "content-type": "application/json" },
        })
      ).status,
      400,
    );
  });

  it("允许写入 null 与 false 等假值", async () => {
    await callAdmin(testHub, "PUT", "/config/flag", { json: { value: false } });
    await callAdmin(testHub, "PUT", "/config/nothing", { json: { value: null } });
    const configs = await publicConfigs();
    assert.equal(configs.flag, false);
    assert.equal(configs.nothing, null);
  });
});

describe("场景模板", () => {
  let testHub: TestHub;
  const scenes = [{ namespace: "n", scene: "s", options: { a: 1 } }];

  beforeEach(async () => {
    testHub = await createAdminTestHub();
  });

  afterEach(async () => {
    await testHub.dispose();
  });

  it("整体替换后列表与客户端接口一致，接受数组与官方响应形状", async () => {
    const imported = await callAdmin<{ count: number }>(testHub, "PUT", "/scenes", {
      json: scenes,
    });
    assert.equal(imported.body.data.count, 1);

    const wrapped = await callAdmin<{ count: number }>(testHub, "PUT", "/scenes", {
      json: { code: 0, data: [...scenes, { namespace: "n", scene: "t", options: {} }] },
    });
    assert.equal(wrapped.body.data.count, 2);

    const listed = await callAdmin<{ scenes: Array<{ scene: string }> }>(testHub, "GET", "/scenes");
    assert.deepEqual(
      listed.body.data.scenes.map((scene) => scene.scene),
      ["s", "t"],
    );
    const client = (await (
      await testHub.app.request(`${HUB_ORIGIN}/api/v1/client/scenes`)
    ).json()) as { data: unknown[] };
    assert.equal(client.data.length, 2);
  });

  it("非法内容返回 400 且原有场景不变", async () => {
    await callAdmin(testHub, "PUT", "/scenes", { json: scenes });
    const bad = await callAdmin(testHub, "PUT", "/scenes", { json: [{ namespace: 1 }] });
    assert.equal(bad.status, 400);
    assert.match(bad.body.msg, /第 1 项场景配置/);
    const notJson = await callAdmin(testHub, "PUT", "/scenes", {
      body: "oops",
      headers: { "content-type": "application/json" },
    });
    assert.equal(notJson.status, 400);
    const duplicated = await callAdmin(testHub, "PUT", "/scenes", { json: [...scenes, ...scenes] });
    assert.equal(duplicated.status, 400);
    assert.match(duplicated.body.msg, /第 2 项与第 1 项.*重复/);
    assert.equal(testHub.hub.scenes.list().length, 1);
  });
});

describe("插件", () => {
  let testHub: TestHub;
  const zipBytes = buildZip([
    pluginManifestEntry({ name: "demo", version: "1.0.0", description: "演示插件" }),
    { name: "skills/hello/SKILL.md", data: "hi" },
  ]);

  beforeEach(async () => {
    testHub = await createAdminTestHub();
  });

  afterEach(async () => {
    await testHub.dispose();
  });

  const upload = (query = "", body: Buffer = zipBytes) =>
    callAdmin<{ plugin: { name: string; version: string; sha256: string; size: number } }>(
      testHub,
      "POST",
      `/plugins${query}`,
      { body, headers: { "content-type": "application/zip" } },
    );

  it("上传后出现在列表与市场清单，包哈希与上传内容一致", async () => {
    const uploaded = await upload("?category=productivity");
    assert.equal(uploaded.status, 200);
    const sha256 = createHash("sha256").update(zipBytes).digest("hex");
    assert.equal(uploaded.body.data.plugin.name, "demo");
    assert.equal(uploaded.body.data.plugin.sha256, sha256);
    assert.equal(uploaded.body.data.plugin.size, zipBytes.length);

    const listed = await callAdmin<{ plugins: Array<{ name: string; category: string | null }> }>(
      testHub,
      "GET",
      "/plugins",
    );
    assert.deepEqual(
      listed.body.data.plugins.map((plugin) => [plugin.name, plugin.category]),
      [["demo", "productivity"]],
    );

    const manifest = (await (
      await testHub.app.request(`${HUB_ORIGIN}/marketplace/marketplace.json`)
    ).json()) as { plugins: Array<{ name: string; source: { sha256: string } }> };
    assert.equal(manifest.plugins[0]?.name, "demo");
    assert.equal(manifest.plugins[0]?.source.sha256, sha256);
  });

  it("压缩包内有多个插件时可用 path 指定目录", async () => {
    const multi = buildZip([
      pluginManifestEntry({ name: "first" }, "repo/plugins/first/"),
      pluginManifestEntry({ name: "second" }, "repo/plugins/second/"),
    ]);
    assert.equal((await upload("", multi)).status, 400);
    const chosen = await upload(`?path=${encodeURIComponent("repo/plugins/second")}`, multi);
    assert.equal(chosen.status, 200);
    assert.equal(chosen.body.data.plugin.name, "second");
  });

  it("非法压缩包返回 400 并给出原因，不留下暂存文件", async () => {
    const notZip = await upload("", Buffer.from("this is not a zip"));
    assert.equal(notZip.status, 400);
    const noManifest = await upload("", buildZip([{ name: "README.md", data: "x" }]));
    assert.equal(noManifest.status, 400);
    assert.match(noManifest.body.msg, /插件清单|顶层目录/);

    assert.equal(testHub.hub.plugins.list().length, 0);
    for (const directory of [
      join(testHub.hub.paths.pluginsDir, ".staging"),
      testHub.hub.paths.uploadsDir,
    ]) {
      if (existsSync(directory)) assert.deepEqual(await readdir(directory), []);
    }
  });

  it("空请求体返回 400", async () => {
    const result = await callAdmin(testHub, "POST", "/plugins", { body: "" });
    assert.equal(result.status, 400);
  });

  it("下架删除包文件与市场条目，重复下架返回 404", async () => {
    await upload();
    const removed = await callAdmin<{ removed: boolean }>(testHub, "DELETE", "/plugins/demo");
    assert.equal(removed.status, 200);
    assert.equal(existsSync(join(testHub.hub.paths.pluginsDir, "demo")), false);
    const manifest = (await (
      await testHub.app.request(`${HUB_ORIGIN}/marketplace/marketplace.json`)
    ).json()) as { plugins: unknown[] };
    assert.deepEqual(manifest.plugins, []);
    assert.equal((await callAdmin(testHub, "DELETE", "/plugins/demo")).status, 404);
  });

  it("超过上传上限返回 413 且不发布", async () => {
    const small = await createAdminTestHub({ HUB_ADMIN_MAX_UPLOAD_MB: "0.001" });
    try {
      const result = await callAdmin(small, "POST", "/plugins", {
        body: Buffer.alloc(4096, 1),
        headers: { "content-type": "application/zip" },
      });
      assert.equal(result.status, 413);
      assert.equal(small.hub.plugins.list().length, 0);
    } finally {
      await small.dispose();
    }
  });
});

describe("模型目录", () => {
  let testHub: TestHub;

  beforeEach(async () => {
    testHub = await createAdminTestHub();
  });

  afterEach(async () => {
    await testHub.dispose();
  });

  const publish = async (revision: number, baseUrl?: string) => {
    const release = await releaseWithIntranetTemplate(revision, baseUrl);
    return callAdmin<{ outcome: string; revision: number; previousRevision: number | null }>(
      testHub,
      "PUT",
      "/catalog",
      { body: JSON.stringify(release), headers: { "content-type": "application/json" } },
    );
  };

  it("未发布时状态为 missing", async () => {
    const result = await callAdmin<{ kind: string }>(testHub, "GET", "/catalog");
    assert.equal(result.body.data.kind, "missing");
  });

  it("发布后状态可见，客户端配置下发完整地址，取消发布后不再下发", async () => {
    const published = await publish(100);
    assert.equal(published.status, 200);
    assert.deepEqual(published.body.data, {
      outcome: "published",
      revision: 100,
      previousRevision: null,
    });

    const state = await callAdmin<{
      kind: string;
      catalog: { revision: number; templates: Array<{ id: string }>; modelRuleCount: number };
    }>(testHub, "GET", "/catalog");
    assert.equal(state.body.data.kind, "published");
    assert.equal(state.body.data.catalog.revision, 100);
    assert.ok(
      state.body.data.catalog.templates.some((template) => template.id === INTRANET_TEMPLATE_ID),
    );

    const configs = (await (
      await testHub.app.request(`${HUB_ORIGIN}/api/v1/client/configs`)
    ).json()) as { data: { configs: Record<string, unknown> } };
    assert.equal(
      configs.data.configs.builtin_provider_config_json,
      `${HUB_ORIGIN}/zcode/builtin/release.json`,
    );

    const removed = await callAdmin<{ removed: boolean }>(testHub, "DELETE", "/catalog");
    assert.equal(removed.status, 200);
    assert.equal((await callAdmin(testHub, "DELETE", "/catalog")).status, 404);
    const after = (await (
      await testHub.app.request(`${HUB_ORIGIN}/api/v1/client/configs`)
    ).json()) as { data: { configs: Record<string, unknown> } };
    assert.equal(after.data.configs.builtin_provider_config_json, undefined);
  });

  it("相同内容重复发布视为无变化", async () => {
    await publish(100);
    const again = await publish(100);
    assert.equal(again.status, 200);
    assert.equal(again.body.data.outcome, "unchanged");
  });

  it("revision 回退或同 revision 内容不同返回 409", async () => {
    await publish(100);
    const lower = await publish(99);
    assert.equal(lower.status, 409);
    assert.match(lower.body.msg, /低于已发布/);
    const conflicting = await publish(100, "http://other.internal.example:9000/v1");
    assert.equal(conflicting.status, 409);
    assert.match(conflicting.body.msg, /内容不同/);
    assert.equal((await publish(101)).status, 200);
  });

  it("非 JSON 与不符合目录格式的内容返回 400", async () => {
    const notJson = await callAdmin(testHub, "PUT", "/catalog", {
      body: "oops",
      headers: { "content-type": "application/json" },
    });
    assert.equal(notJson.status, 400);
    assert.match(notJson.body.msg, /不是合法 JSON/);
    const wrongShape = await callAdmin(testHub, "PUT", "/catalog", { json: { hello: "world" } });
    assert.equal(wrongShape.status, 400);
    assert.match(wrongShape.body.msg, /不符合内置模型目录格式/);
  });

  it("请求体超过 10 MB 返回 413", async () => {
    const result = await callAdmin(testHub, "PUT", "/catalog", {
      body: "x".repeat(11 * MEGABYTE),
      headers: { "content-type": "application/json" },
    });
    assert.equal(result.status, 413);
  });
});
