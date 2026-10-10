import { z } from "zod";

const PERSONAL_CONFIG_NAMESPACES = new Set([
  "appsettings",
  "rendererpreferences",
  "agentpreferences",
  "organizationresources",
]);

/** 个人配置没有 Hub 写入所有权，兼容键也不能绕过命名空间边界。 */
export function isPersonalClientConfigKey(key: string): boolean {
  return PERSONAL_CONFIG_NAMESPACES.has(key.split(/[._-]/u)[0]!.toLowerCase());
}

export function isDisabledClientConfigKey(key: string): boolean {
  return /^rendererActionTrace(?:[._-]|$)/iu.test(key);
}

/** 已退出管理的个人项与关闭的运行跟踪均不进入公开回复。 */
export function isUnpublishedClientConfigKey(key: string): boolean {
  return isPersonalClientConfigKey(key) || isDisabledClientConfigKey(key);
}

/** 拒绝序列化后丢值或变成 null 的配置，避免导入成功但实际内容不同。 */
export function assertClientConfigJson(value: unknown): void {
  visit(value, new Set<object>(), 0);
  if (!z.json().safeParse(value).success) throw new Error("客户端配置必须是完整、安全的 JSON");
}

function visit(value: unknown, ancestors: Set<object>, depth: number): void {
  if (value === null || typeof value !== "object") return;
  if (depth > 64 || ancestors.has(value)) throw new Error("客户端配置对象结构不正确");
  ancestors.add(value);
  for (const [key, child] of Object.entries(value)) {
    if (["__proto__", "prototype", "constructor"].includes(key))
      throw new Error("客户端配置包含不允许的对象字段");
    visit(child, ancestors, depth + 1);
  }
  ancestors.delete(value);
}
