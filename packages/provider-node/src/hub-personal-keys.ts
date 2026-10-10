import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { atomicWritePrivateTextFile, withFileLock } from "@tcode/shared/node";
import {
  ApiKeyAccessConfig,
  ProviderConfig,
  ProviderConfigMap,
  type HubManagedProviderConfigSnapshot,
} from "@tcode/provider";

/** 个人密钥独立于 Hub 缓存；完整身份包含端点、Hub 实例及配置 ID。 */
export class HubPersonalKeys {
  constructor(readonly filePath: string) {}

  async read(): Promise<Record<string, string>> {
    try {
      const info = await stat(this.filePath);
      if (info.size > 2 * 1024 * 1024) throw new Error("个人密钥文件超过限制");
      const data: unknown = JSON.parse(await readFile(this.filePath, "utf8"));
      if (!data || typeof data !== "object" || Array.isArray(data))
        throw new Error("个人密钥文件无效");
      const result: Record<string, string> = Object.create(null);
      for (const [id, key] of Object.entries(data)) {
        if (
          !id.startsWith("hub:") ||
          typeof key !== "string" ||
          key.length > 8192 ||
          /\p{Cc}/u.test(key)
        )
          throw new Error("个人密钥文件无效");
        if (key) result[id] = key;
      }
      return result;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return Object.create(null);
      throw new Error("个人密钥文件读取失败，请检查本地文件权限与内容");
    }
  }

  async save(providerId: string, value: string | null): Promise<void> {
    if (!providerId.startsWith("hub:") || providerId.length > 256)
      throw new Error("受管模型身份无效");
    if (
      value !== null &&
      (typeof value !== "string" || value.length > 8192 || /\p{Cc}/u.test(value))
    )
      throw new Error("访问密钥格式无效");
    await withFileLock(this.filePath, async () => {
      const keys = await this.read();
      const key = value?.trim();
      if (key) keys[providerId] = key;
      else delete keys[providerId];
      await atomicWritePrivateTextFile(this.filePath, JSON.stringify(keys));
    });
  }

  async project(
    snapshot: HubManagedProviderConfigSnapshot,
  ): Promise<HubManagedProviderConfigSnapshot> {
    const keys = await this.read();
    const effective = Object.fromEntries(
      Object.entries(keys).filter(([id]) => snapshot.providers.has(id)),
    );
    return {
      ...snapshot,
      revision: `${snapshot.revision}:personal:${createHash("sha256").update(JSON.stringify(effective)).digest("hex")}`,
      providers: new ProviderConfigMap(
        snapshot.providers.rules().map((rule) => ({
          ...rule,
          config: effective[rule.providerId]
            ? rule.config.overlay(
                new ProviderConfig({
                  access: new ApiKeyAccessConfig({ apiKey: effective[rule.providerId] }),
                }),
              )
            : rule.config,
        })),
      ),
    };
  }
}
