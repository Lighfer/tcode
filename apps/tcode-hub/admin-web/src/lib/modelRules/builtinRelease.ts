/**
 * 客户端内置规则文件（config/provider/tcode-builtin.json）在构建时作为带哈希的静态数据资源
 * 随管理页发布：展示的默认值与终端实际使用的规则同源，规则文件更新后重新构建 Hub 即可同步。
 * 它按需从 Hub 同源加载，不写进脚本：脚本产物不允许出现外部地址，而规则表里的服务商网址只是匹配数据。
 * 解析它的客户端规则引擎体积较大，同样延迟到首次使用时再加载。
 */
import releaseUrl from "../../../../../../config/provider/tcode-builtin.json?url";
import type { BuiltinRules } from "./builtinRules.js";

async function readRelease(): Promise<unknown> {
  const response = await fetch(releaseUrl).catch(() => {
    throw new Error("无法加载模型规则文件，请检查网络后重试");
  });
  if (!response.ok) throw new Error(`模型规则文件加载失败（HTTP ${response.status}）`);
  return response.json().catch(() => {
    throw new Error("模型规则文件格式不正确");
  });
}

async function createRules(): Promise<BuiltinRules> {
  const [release, { createBuiltinRules }] = await Promise.all([
    readRelease(),
    import("./builtinRules.js"),
  ]);
  return createBuiltinRules(release);
}

let pending: Promise<BuiltinRules> | undefined;

/** 加载一次后复用；失败时清除缓存，下一次调用会重新加载。 */
export function loadBuiltinRules(): Promise<BuiltinRules> {
  pending ??= createRules().catch((error: unknown) => {
    pending = undefined;
    throw error;
  });
  return pending;
}
