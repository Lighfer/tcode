import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { CLIENT_CONFIGS_SETTING_KEY } from "../src/store/clientConfigs.js";
import { createTestHub, listenOnAddress, type TestHub } from "./helpers.js";
import { fetchApiClient, importRepoModule } from "./repoModules.js";

interface ScenesService {
  list(): Promise<{ code: number; msg: string; data: Array<{ namespace: string; scene: string }> }>;
}

interface Rollout {
  refresh(): Promise<{ enabled: boolean; configVersion?: string }>;
}

type RolloutFactory = (options: {
  fetchConfig: (signal: AbortSignal) => Promise<unknown>;
  logger: { warn: (...args: unknown[]) => void };
}) => Rollout;

describe("客户端契约：configs 与 scenes 被真实客户端代码正确解析", () => {
  let testHub: TestHub;
  let origin: string;
  let closeServer: () => Promise<void>;

  before(async () => {
    testHub = await createTestHub();
    const listening = await listenOnAddress(testHub.app);
    origin = listening.origin;
    closeServer = listening.close;
    // 客户端在模块加载时从环境变量解析端点，必须先于动态导入设置。
    process.env.TCODE_BASE_URL = origin;
    testHub.hub.scenes.replaceAll([
      { namespace: "automation", scene: "scheduled-task", options: { a: { id: "a" } } },
      { namespace: "chat", scene: "draft-suggestion", options: {} },
    ]);
  });

  after(async () => {
    await closeServer();
    await testHub.dispose();
  });

  it("场景服务经由默认端点解析到 Hub，并原样返回官方形状的数据", async () => {
    const { createClientScenesService } = await importRepoModule<{
      createClientScenesService(deps: { apiClient: typeof fetchApiClient }): ScenesService;
    }>("packages/services/src/client-scenes/clientScenesService.ts");
    const response = await createClientScenesService({ apiClient: fetchApiClient }).list();
    assert.equal(response.code, 0);
    assert.deepEqual(
      response.data.map((scene) => scene.scene),
      ["scheduled-task", "draft-suggestion"],
    );
  });

  it("桌面上下文提示词灰度：Hub 默认下发被解析为启用", async () => {
    const { createDesktopContextPromptRollout } = await importRepoModule<{
      createDesktopContextPromptRollout: RolloutFactory;
    }>("packages/desktop/src/main/desktopContextPromptRollout.ts");
    const rollout = createDesktopContextPromptRollout({
      fetchConfig: async (signal) =>
        (await fetch(`${origin}/api/v1/client/configs`, { signal })).json(),
      logger: { warn: () => undefined },
    });
    assert.deepEqual(await rollout.refresh(), { enabled: true, configVersion: "hub" });
  });

  it("桌面上下文提示词灰度：管理员关闭后客户端按关闭处理", async () => {
    testHub.hub.settings.setJson(CLIENT_CONFIGS_SETTING_KEY, {
      desktopContextPrompt: { enabled: false, config_version: "off" },
    });
    const { createDesktopContextPromptRollout } = await importRepoModule<{
      createDesktopContextPromptRollout: RolloutFactory;
    }>("packages/desktop/src/main/desktopContextPromptRollout.ts");
    const rollout = createDesktopContextPromptRollout({
      fetchConfig: async (signal) =>
        (await fetch(`${origin}/api/v1/client/configs`, { signal })).json(),
      logger: { warn: () => undefined },
    });
    assert.deepEqual(await rollout.refresh(), { enabled: false, configVersion: "off" });
  });
});
