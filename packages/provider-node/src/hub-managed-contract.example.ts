import { decodeHubManagedRelease, projectHubManagedRelease } from "./hub-managed-release.js";
import { HubClientControlSupervisor } from "./hub-control/hubClientControl.js";

/** 公开适配器只接收事实数据；读取消费者不拥有下载或 Personal 写入。 */
export const exampleHubManagedSnapshot = projectHubManagedRelease(
  "http://127.0.0.1:9559",
  decodeHubManagedRelease({
    instanceId: "11111111-1111-4111-8111-111111111111",
    revision: 1,
    presets: [
      {
        id: "22222222-2222-4222-8222-222222222222",
        name: "示例受管模型",
        apiType: "openai-chat-completions",
        baseUrl: "http://127.0.0.1:9558",
        apiKey: null,
        modelIds: ["example-model"],
        defaultModelId: "example-model",
      },
    ],
  }),
);

/** 装配者提供平台元数据和传输；窗口与 Agent 读取相同文件，不再创建控制所有者。 */
export function createExampleHubControl(configRoot: string, managedFilePath: string) {
  return new HubClientControlSupervisor({
    configRoot,
    managedFilePath,
    resolveEndpointOrigin: () => "http://127.0.0.1:9559",
    request: fetch,
    metadata: {
      platform: "win32",
      osVersion: "示例版本",
      architecture: "x64",
      appVersion: "0.0.6",
    },
  });
}
