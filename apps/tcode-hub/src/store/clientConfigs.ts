import type { SettingsStore } from "./settings.js";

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

  overrides(): Record<string, unknown> {
    return this.settings.getJson<Record<string, unknown>>(CLIENT_CONFIGS_SETTING_KEY, {});
  }

  /** 默认值与覆盖项合并后的结果，覆盖项优先。 */
  effective(): Record<string, unknown> {
    return { ...DEFAULT_CLIENT_CONFIGS, ...this.overrides() };
  }

  set(key: string, value: unknown): void {
    if (!CLIENT_CONFIG_KEY_PATTERN.test(key)) {
      throw new ClientConfigError(
        `配置键必须以字母开头，只含字母、数字与 _ . -，长度不超过 128: ${key}`,
      );
    }
    this.settings.setJson(CLIENT_CONFIGS_SETTING_KEY, { ...this.overrides(), [key]: value });
  }

  /** 不校验键名：允许移除更严格的键名规则生效之前写入的历史键。 */
  unset(key: string): void {
    const overrides = this.overrides();
    delete overrides[key];
    this.settings.setJson(CLIENT_CONFIGS_SETTING_KEY, overrides);
  }
}
