import { mkdir } from "node:fs/promises";
import { isAbsolute, relative, resolve } from "node:path";
import {
  extensionGlobalId,
  type CommandCall,
  type ExtensionDeclaration,
  type ExtensionModule,
  type ExtensionRunState,
  type SlotScopeKey,
  type SlotValue,
  type ViewDefinition,
  type ViewServerFactory,
} from "@tcode/shared/extension-host";
import type { ExtensionContextHandle } from "#src/extension-host/extensionContext.js";

export const ACTIVATION_TIMEOUT_MS = 10_000;

export interface ExtensionRecord {
  decl: ExtensionDeclaration;
  /** 声明变更判断：整份声明。设置值不在声明里，设置变化不重启扩展。 */
  declKey: string;
  activationEvents: Set<string>;
  state: ExtensionRunState;
  reason?: string;
  activation: Promise<void> | null;
  context: ExtensionContextHandle | null;
  module: ExtensionModule | null;
  commands: Map<string, (call: CommandCall) => unknown>;
  views: Map<string, ViewDefinition | ViewServerFactory>;
  /** 本扩展已声明的条目全局 id。 */
  itemIds: Set<string>;
}

/** 激活期间的注册先缓存，成功返回后一起生效。 */
export interface ActivationTransaction {
  commands: Map<string, (call: CommandCall) => unknown>;
  views: Map<string, ViewDefinition | ViewServerFactory>;
  values: Map<string, Map<SlotScopeKey, SlotValue | null>>;
}

export function declarationKey(decl: ExtensionDeclaration): string {
  return JSON.stringify(decl);
}

export function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolvePromise, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolvePromise(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

/** 插件数据目录：激活前建好，缺少时提示升级 TCode，错误消息不回传本机绝对路径。 */
export async function ensureDataPath(dataPath: string | undefined): Promise<void> {
  if (!dataPath) throw new Error("the agent did not report the plugin data path; update TCode");
  try {
    await mkdir(dataPath, { recursive: true });
  } catch (error) {
    const code = (error as NodeJS.ErrnoException | null)?.code;
    throw new Error(`could not create the plugin data directory (${code ?? "error"})`);
  }
}

export function resolvePluginEntryPath(rootPath: string, main: string): string {
  const entry = resolve(rootPath, main);
  const rel = relative(rootPath, entry);
  if (rel.startsWith("..") || isAbsolute(rel)) {
    throw new Error("main resolves outside the plugin root");
  }
  return entry;
}

export function describeExtensionError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function createExtensionRecord(
  decl: ExtensionDeclaration,
  declKey: string,
  failedReason: string | undefined,
): ExtensionRecord {
  return {
    decl,
    declKey,
    activationEvents: new Set(decl.activationEvents),
    state: failedReason ? "failed" : "resolved",
    ...(failedReason ? { reason: failedReason } : {}),
    activation: null,
    context: null,
    module: null,
    commands: new Map(),
    views: new Map(),
    itemIds: new Set(decl.slotItems.map((id) => extensionGlobalId(decl.pluginId, id))),
  };
}

/** 从动态导入结果解出包含 `activate` 入口的扩展模块对象。 */
export function extractActivatedExtensionModule(loaded: unknown): ExtensionModule {
  const candidate = loaded as Partial<ExtensionModule> | { default?: Partial<ExtensionModule> };
  const module =
    typeof (candidate as Partial<ExtensionModule>)?.activate === "function"
      ? (candidate as Partial<ExtensionModule>)
      : (candidate as { default?: Partial<ExtensionModule> })?.default;
  if (!module || typeof module.activate !== "function") {
    throw new Error("entry does not export activate()");
  }
  return module as ExtensionModule;
}
