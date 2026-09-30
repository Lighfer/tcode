import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

export interface ReleaseJson {
  schemaVersion: number;
  revision: number;
  config: {
    providerConfigRules: { templateRules: unknown[]; providerRules: unknown[] };
    modelConfigRules: {
      modelRules: unknown[];
      templateModelRules: unknown[];
      [key: string]: unknown[];
    };
  };
}

export const INTRANET_TEMPLATE_ID = "hub-intranet-llm";

/** 客户端随安装包内置的目录，是发布新目录时的基线。 */
export const BUNDLED_RELEASE_FILE = resolve(
  import.meta.dirname,
  "../../../config/provider/tcode-builtin.json",
);

export async function loadBundledRelease(): Promise<ReleaseJson> {
  return JSON.parse(await readFile(BUNDLED_RELEASE_FILE, "utf8")) as ReleaseJson;
}

/** 在基线目录上追加一个内网 OpenAI 兼容模型模板，并使用指定的 revision。 */
export async function releaseWithIntranetTemplate(
  revision: number,
  baseUrl = "http://llm.internal.example:8000/v1",
): Promise<ReleaseJson> {
  const release = await loadBundledRelease();
  release.revision = revision;
  release.config.providerConfigRules.templateRules.push({
    templateId: INTRANET_TEMPLATE_ID,
    templateNameMap: { "zh-CN": "内网模型", "en-US": "Intranet model" },
    config: {
      access: { type: "api-key" },
      api: { type: "openai-chat-completions", baseUrl },
      builtinModelIds: ["intranet-model"],
      logo: { type: "builtin", key: "qwen" },
    },
  });
  release.config.modelConfigRules.modelRules.push({
    modelMatch: "intranet-model",
    config: {
      properties: {
        contextWindow: 131072,
        inputFormat: { supportsImage: true, supportsVideo: false },
      },
    },
  });
  release.config.modelConfigRules.templateModelRules.push({
    templateId: INTRANET_TEMPLATE_ID,
    modelId: "intranet-model",
    config: { enabled: true },
  });
  return release;
}
