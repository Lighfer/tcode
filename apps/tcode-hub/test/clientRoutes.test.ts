import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { CLIENT_CONFIGS_SETTING_KEY } from "../src/store/clientConfigs.js";
import { parseSceneConfigs } from "../src/store/scenes.js";
import { createTestHub, type TestHub } from "./helpers.js";

interface ConfigsResponse {
  code: number;
  success: boolean;
  msg: string;
  data: { configs: Record<string, unknown> };
}

describe("客户端配置与场景接口", () => {
  let testHub: TestHub;

  beforeEach(async () => {
    testHub = await createTestHub();
  });

  afterEach(async () => {
    await testHub.dispose();
  });

  it("默认下发桌面上下文提示词开启，且不下发未提供的功能开关", async () => {
    const response = await testHub.app.request(
      "/api/v1/client/configs?app_version=0.0.6&platform=win32",
    );
    const body = (await response.json()) as ConfigsResponse;
    assert.equal(response.status, 200);
    assert.equal(body.code, 0);
    assert.equal(body.success, true);
    assert.deepEqual(body.data.configs.desktopContextPrompt, {
      enabled: true,
      config_version: "hub",
    });
    assert.equal(body.data.configs.rendererActionTrace, undefined);
    assert.equal(body.data.configs.builtin_provider_config_json, undefined);
  });

  it("管理员覆盖项优先于默认值", async () => {
    testHub.hub.settings.setJson(CLIENT_CONFIGS_SETTING_KEY, {
      desktopContextPrompt: { enabled: false, config_version: "custom" },
      dynamicWorkflow: { mode: "disabled" },
    });
    const body = (await (
      await testHub.app.request("/api/v1/client/configs")
    ).json()) as ConfigsResponse;
    assert.deepEqual(body.data.configs.desktopContextPrompt, {
      enabled: false,
      config_version: "custom",
    });
    assert.deepEqual(body.data.configs.dynamicWorkflow, { mode: "disabled" });
  });

  it("发布内置模型目录后，按请求来源下发完整下载地址", async () => {
    await mkdir(dirname(testHub.hub.paths.builtinReleaseFile), { recursive: true });
    await writeFile(testHub.hub.paths.builtinReleaseFile, "{}");
    const response = await testHub.app.request("http://hub.internal:51234/api/v1/client/configs");
    const body = (await response.json()) as ConfigsResponse;
    assert.equal(
      body.data.configs.builtin_provider_config_json,
      "http://hub.internal:51234/zcode/builtin/release.json",
    );
  });

  it("显式配置对外地址时优先使用，并接受反向代理声明的协议", async () => {
    await mkdir(dirname(testHub.hub.paths.builtinReleaseFile), { recursive: true });
    await writeFile(testHub.hub.paths.builtinReleaseFile, "{}");

    const forwarded = await testHub.app.request("http://hub.internal/api/v1/client/configs", {
      headers: { "x-forwarded-proto": "https" },
    });
    const forwardedBody = (await forwarded.json()) as ConfigsResponse;
    assert.equal(
      forwardedBody.data.configs.builtin_provider_config_json,
      "https://hub.internal/zcode/builtin/release.json",
    );

    const configured = await createTestHub({
      HUB_PUBLIC_URL: "https://tcode.example.internal:8443/ignored/path",
    });
    try {
      await mkdir(dirname(configured.hub.paths.builtinReleaseFile), { recursive: true });
      await writeFile(configured.hub.paths.builtinReleaseFile, "{}");
      const body = (await (
        await configured.app.request("/api/v1/client/configs")
      ).json()) as ConfigsResponse;
      assert.equal(
        body.data.configs.builtin_provider_config_json,
        "https://tcode.example.internal:8443/zcode/builtin/release.json",
      );
    } finally {
      await configured.dispose();
    }
  });

  it("场景接口按官方响应形状返回导入的模板", async () => {
    const scenes = parseSceneConfigs({
      code: 0,
      data: [{ namespace: "automation", scene: "scheduled-task", options: { a: { id: "a" } } }],
    });
    testHub.hub.scenes.replaceAll(scenes);
    const body = (await (await testHub.app.request("/api/v1/client/scenes")).json()) as {
      code: number;
      msg: string;
      data: Array<{ namespace: string; scene: string }>;
    };
    assert.equal(body.code, 0);
    assert.equal(body.data.length, 1);
    assert.equal(body.data[0]?.scene, "scheduled-task");
  });

  it("导入场景时整体替换旧数据，非法输入被拒绝且不破坏现有数据", () => {
    testHub.hub.scenes.replaceAll([{ namespace: "n", scene: "old", options: {} }]);
    assert.throws(() => parseSceneConfigs({ data: "x" }), /场景配置必须是数组/);
    assert.throws(() => parseSceneConfigs([{ namespace: "n", scene: "s" }]), /第 1 项场景配置缺少/);
    assert.deepEqual(
      testHub.hub.scenes.list().map((scene) => scene.scene),
      ["old"],
    );
    testHub.hub.scenes.replaceAll([{ namespace: "n", scene: "new", options: {} }]);
    assert.deepEqual(
      testHub.hub.scenes.list().map((scene) => scene.scene),
      ["new"],
    );
  });
});
