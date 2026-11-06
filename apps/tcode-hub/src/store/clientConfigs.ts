import type { SettingsStore } from "./settings.js";
import { z } from "zod";
import {
  assertClientConfigJson,
  isPersonalClientConfigKey,
  isDisabledClientConfigKey,
  isUnpublishedClientConfigKey,
} from "./clientConfigInput.js";
import {
  parseSharedHelpConfig,
  parseSharedMarketOrder,
  parseSharedUiRecommendations,
} from "./sharedClientConfigInput.js";

export const CLIENT_CONFIGS_SETTING_KEY = "client.configs";

/** 客户端配置键：字母开头，仅含字母、数字与 `_.-`，与官方下发的键名风格一致。 */
const CLIENT_CONFIG_KEY_PATTERN = /^[A-Za-z][A-Za-z0-9_.-]{0,127}$/u;

/** 管理员未覆盖时的默认下发项：桌面上下文提示词随 Hub 启用。 */
export const DEFAULT_CLIENT_CONFIGS: Readonly<Record<string, unknown>> = {
  desktopContextPrompt: { enabled: true, config_version: "hub" },
};

export class ClientConfigError extends Error {}

/**
 * 下发给客户端的配置覆盖项：CLI、管理界面与 /api/v1/client/configs 共用的唯一读写入口。
 * 覆盖项整体保存为 settings 中的一个 JSON 对象。
 */
export class ClientConfigStore {
  constructor(private readonly settings: SettingsStore) {}

  private storedOverrides(): Record<string, unknown> {
    return this.settings.getJson<Record<string, unknown>>(CLIENT_CONFIGS_SETTING_KEY, {});
  }

  overrides(): Record<string, unknown> {
    // 误加的历史个人项留在原数据库，过滤发布投影，避免继续下发或导出私有连接。
    return Object.fromEntries(
      Object.entries(this.storedOverrides()).filter(([key]) => !isUnpublishedClientConfigKey(key)),
    );
  }

  /** 默认值与覆盖项合并后的结果，覆盖项优先。 */
  effective(): Record<string, unknown> {
    const configs = { ...DEFAULT_CLIENT_CONFIGS, ...this.overrides() };
    // 旧目录地址已退役，历史数据不得重新进入客户端发布投影。
    delete configs.builtin_provider_config_json;
    return configs;
  }

  private validate(key: string, value: unknown): unknown {
    if (isDisabledClientConfigKey(key))
      throw new ClientConfigError("运行跟踪已关闭，不能由 Hub 配置或下发");
    if (isPersonalClientConfigKey(key))
      throw new ClientConfigError("个人设置与资源由各自客户端配置，不能在 Hub 统一下发");
    if (key === "builtin_provider_config_json")
      throw new ClientConfigError("此旧配置已停用，请在模型配置中设置参数");
    if (
      key === "desktopContextPrompt" &&
      !z
        .object({ enabled: z.boolean(), config_version: z.string().max(128).optional() })
        .strict()
        .safeParse(value).success
    )
      throw new ClientConfigError(
        "桌面上下文配置需要 enabled 布尔开关和可选的 config_version 文本",
      );
    if (!CLIENT_CONFIG_KEY_PATTERN.test(key)) {
      throw new ClientConfigError(
        `配置键必须以字母开头，只含字母、数字与 _ . -，长度不超过 128: ${key}`,
      );
    }
    try {
      if (key === "feedbackUrl") return parseSharedHelpConfig(value);
      if (key === "pluginStoreOrder") return parseSharedMarketOrder(value);
      if (key === "uiPluginRecommendations") return parseSharedUiRecommendations(value);
    } catch (error) {
      throw new ClientConfigError(error instanceof Error ? error.message : "共享配置不正确");
    }
    return value;
  }

  set(key: string, value: unknown): void {
    this.merge({ [key]: value });
  }

  /** 全部校验后单次保存，非法混合导入不留下部分配置或改动历史个人数据。 */
  merge(values: Record<string, unknown>): void {
    try {
      // 已知字段会归一化文字和列表；先检查原输入，不能借解析器丢弃undefined等非法值。
      assertClientConfigJson(values);
    } catch {
      throw new ClientConfigError("客户端配置必须是完整、安全的 JSON，请核对值和对象层级");
    }
    const validated = Object.fromEntries(
      Object.entries(values).map(([key, value]) => [key, this.validate(key, value)]),
    );
    try {
      assertClientConfigJson(validated);
    } catch {
      throw new ClientConfigError("客户端配置必须是完整、安全的 JSON，请核对值和对象层级");
    }
    this.settings.setJson(CLIENT_CONFIGS_SETTING_KEY, { ...this.storedOverrides(), ...validated });
  }

  /** 不校验键名：允许移除更严格的键名规则生效之前写入的历史键。 */
  unset(key: string): void {
    const overrides = this.storedOverrides();
    delete overrides[key];
    this.settings.setJson(CLIENT_CONFIGS_SETTING_KEY, overrides);
  }
}
