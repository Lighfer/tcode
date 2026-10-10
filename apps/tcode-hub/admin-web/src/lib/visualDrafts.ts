export interface VisualSceneItem {
  id: string;
  type: string;
  labels: Record<string, string>;
  contents: Record<string, string>;
  img?: string;
  defaults?: Record<string, string[]>;
}
export interface VisualSceneOption {
  id: string;
  type: string;
  contents: Record<string, string>;
  items: VisualSceneItem[];
}
export interface VisualSceneDraft {
  namespace: string;
  scene: string;
  options: Record<string, VisualSceneOption>;
}
export function createSceneDraft(scene: "draft-suggestion" | "scheduled-task"): VisualSceneDraft {
  const scheduled = scene === "scheduled-task";
  const prompts: VisualSceneOption = {
    id: "prompts",
    type: "prompts",
    contents: { cn: "提示词", en: "Prompts" },
    items: [
      {
        id: "first-prompt",
        type: "prompt",
        labels: {
          cn: scheduled ? "每日检查" : "开始工作",
          en: scheduled ? "Daily check" : "Get started",
        },
        contents: {
          cn: scheduled ? "检查工作区的当前状态，列出需要处理的事项。" : "帮我了解当前工作区。",
          en: scheduled
            ? "Check the workspace and list items that need attention."
            : "Help me understand this workspace.",
        },
        img: "sparkles",
        ...(scheduled ? { defaults: { cronExpr: ["daily-0900"] } } : {}),
      },
    ],
  };
  return {
    namespace: "tcode",
    scene,
    options: {
      prompts,
      ...(scheduled
        ? {
            cronExpr: {
              id: "cronExpr",
              type: "cronExpr",
              contents: { cn: "调度", en: "Schedule" },
              items: [
                {
                  id: "daily-0900",
                  type: "cronExpr",
                  labels: { cn: "每天 09:00", en: "Daily at 09:00" },
                  contents: { cn: "0 9 * * *", en: "0 9 * * *" },
                },
              ],
            },
          }
        : {}),
    },
  };
}
export function createCatalogDraft(revision = Date.now()) {
  return {
    schemaVersion: 1,
    revision,
    config: {
      providerConfigRules: { templateRules: [] as unknown[], providerRules: [] as unknown[] },
      modelConfigRules: {
        modelRules: [] as unknown[],
        modelApiRules: [] as unknown[],
        providerSiteRules: [] as unknown[],
        builtinProviderModelRules: [] as unknown[],
        templateModelRules: [] as unknown[],
      },
    },
  };
}
export function createCatalogTemplate(modelId = "local-model") {
  return {
    templateId: "custom-intranet",
    templateNameMap: { "zh-CN": "内网供应商", "en-US": "Intranet provider" },
    config: {
      access: { type: "api-key" },
      api: { type: "openai-chat-completions", baseUrl: null },
      builtinModelIds: [modelId],
    },
  };
}
export function createCatalogModelRule(modelId = "local-model") {
  return {
    modelMatch: modelId,
    config: {
      properties: {
        contextWindow: 131072,
        inputFormat: { supportsImage: false, supportsVideo: false },
      },
    },
  };
}
