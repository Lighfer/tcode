import type {
  ControlSyncInput,
  ControlSyncReply,
  HubModelConfigSnapshot,
  OfficialMirrorStatus,
  UsageQuery,
} from "./contract.js";
import type { HubUsageEvent } from "@tcode/shared";

/** 配置 ID 不随改名改变；版本与 Hub 实例身份共同用于持续同步。 */
const modelConfigSnapshot: HubModelConfigSnapshot = {
  instanceId: "00000000-0000-4000-8000-000000000001",
  revision: 1,
  presets: [
    {
      id: "00000000-0000-4000-8000-000000000002",
      name: "内网模型",
      apiType: "openai-chat-completions",
      baseUrl: "http://127.0.0.1:8080/v1",
      apiKey: null,
      modelIds: ["local-model"],
      defaultModelId: "local-model",
      modelSettings: {
        "local-model": {
          contextWindow: 131072,
          maxOutputTokens: { max: 8192 },
          reasoningLevel: {
            values: ["low", "medium", "high"],
            map: '{"reasoning_effort": reasoningLevel}',
          },
        },
      },
    },
  ],
};

void modelConfigSnapshot;

/** 首轮不携带模型版本；后续使用已持久应用的版本确认，等待期间可被新配置或应收消息唤醒。 */
const controlRequest: ControlSyncInput = {
  terminal: {
    id: "00000000-0000-4000-8000-000000000003",
    credential: "A".repeat(43),
    platform: "win32",
    osVersion: "10.0",
    architecture: "x64",
    appVersion: "0.0.6",
    modelVersion: null,
  },
  acknowledgedMessageIds: [],
  waitMs: 0,
};

const controlReply: ControlSyncReply = {
  terminalId: controlRequest.terminal.id,
  modelVersion: {
    instanceId: modelConfigSnapshot.instanceId,
    revision: modelConfigSnapshot.revision,
  },
  models: modelConfigSnapshot,
  messages: [],
  serverTime: 1_790_000_000_000,
};

void controlReply;
const mirrorStatus: OfficialMirrorStatus = { enabled: false, refreshedAt: null, plugins: [] };
void mirrorStatus;
import type { HubSkillManifest } from "./contract.js";
const offlineSkillExample: HubSkillManifest = {
  schemaVersion: 1,
  id: "example",
  name: "离线技能示例",
  description: "无外部运行时依赖的技能",
  version: "1.0.0",
  source: { repository: "https://github.com/example/skills", commit: "0".repeat(40) },
  platform: "win32-x64",
  skillRoot: "source/example",
  pluginRoot: "source",
  runtimes: {},
  dependencies: [],
  disableArchifyUpdate: false,
  offlineVerified: true,
};
void offlineSkillExample;

/** 只投递用量事实；同一终端、记录 ID 和修订号重传不会重复计数。 */
const usageEvent: HubUsageEvent = {
  eventId: "00000000-0000-4000-8000-000000000004",
  revision: 1,
  providerId: "local-provider",
  modelId: "local-model",
  status: "completed",
  startedAt: 1_790_000_000_000,
  durationMs: 1200,
  timeToFirstTokenMs: 200,
  inputTokens: 100,
  outputTokens: 20,
  reasoningTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  totalTokens: 120,
  retryCount: 0,
};
const usageQuery: UsageQuery = {
  from: usageEvent.startedAt,
  to: usageEvent.startedAt + 86_400_000,
  groupBy: "model",
  sort: "totalTokens",
  order: "desc",
  page: 1,
  pageSize: 25,
};
void usageQuery;
