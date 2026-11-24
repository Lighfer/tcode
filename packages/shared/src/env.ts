import type { TCodeRuntimeEnv } from "./runtimeEnv.js";

export type TCodeEnv = "test" | "production";
/** 安装包身份：决定应用名、app id、Electron 数据目录与更新策略；与后端环境 `TCodeEnv` 是两个轴。 */
export type TCodeProductFlavor = "production" | "preview";
export type ArmsRumEnv = "local" | "prod";

// 非构建环境（如 e2e 测试的 mocha）下 define 不存在，用 typeof 检查 + fallback 避免 ReferenceError
declare const __TCODE_ENV__: string;
declare const __TCODE_PRODUCT_FLAVOR__: string;

export function normalizeTCodeEnv(value: string | undefined): TCodeEnv {
  return value?.trim().toLowerCase() === "production" ? "production" : "test";
}

export const TCODE_ENV = normalizeTCodeEnv(
  typeof __TCODE_ENV__ !== "undefined" ? __TCODE_ENV__ : undefined,
);

/**
 * 身份缺省跟随后端环境（test → preview，production → production）。
 * 桌面构建通过 `TCODE_PREVIEW_IDENTITY=1` 显式注入 preview，得到连接生产后端的 Preview 包；
 * 未注入 define 的 bundle（web、CLI、测试）沿用旧的单轴语义。
 */
export function normalizeTCodeProductFlavor(
  value: string | undefined,
  tcodeEnv: TCodeEnv,
): TCodeProductFlavor {
  const normalized = value?.trim().toLowerCase();
  if (normalized === "production" || normalized === "preview") {
    return normalized;
  }
  return tcodeEnv === "production" ? "production" : "preview";
}

export const TCODE_PRODUCT_FLAVOR = normalizeTCodeProductFlavor(
  typeof __TCODE_PRODUCT_FLAVOR__ !== "undefined" ? __TCODE_PRODUCT_FLAVOR__ : undefined,
  TCODE_ENV,
);
export const TCODE_APP_VERSION_ENV = "TCODE_APP_VERSION" as const;
export const TCODE_BUILD_COMMIT_ID_ENV = "TCODE_BUILD_COMMIT_ID" as const;

/**
 * 界面语言环境变量（供独立 CLI 或扩展继承，默认不设置时由各自配置决定）。
 */
export const TCODE_CLIENT_LANGUAGE_ENV = "TCODE_CLIENT_LANGUAGE" as const;

// ── 运行时环境变量（不经过编译打包，启动时从 process.env 读取） ──
// 启用调试模式，值为 inspect-brk 的端口号，如 TCODE_DEBUG=9230
export const RUNTIME_TCODE_DEBUG =
  typeof process !== "undefined" ? process.env.TCODE_DEBUG : undefined;

/**
 * 遥测总开关，固定关闭：不启动 ARMS RUM、不上报数仓事件、不导出本地 TTFT 与动作追踪，
 * 也不向 host/agent 转发 OTLP 连接配置。这是产品策略而非运行时配置，环境变量无法重新打开。
 * 内网 Hub 的最小模型用量通过独立的本地事实投递合同接纳，不恢复上述外部遥测。
 */
export const TCODE_TELEMETRY_ENABLED: boolean = false;

/** 数仓事件上报端点：仅在遥测总开关开启时才会被使用。 */
export const TCODE_TELEMETRY_REPORT_ENDPOINT =
  typeof process !== "undefined" ? (process.env.TCODE_TELEMETRY_REPORT_ENDPOINT ?? "") : "";

/** ARMS RUM 接入端点：仅在遥测总开关开启时才会被使用。 */
export const TCODE_ARMS_RUM_ENDPOINT =
  typeof process !== "undefined" ? (process.env.TCODE_ARMS_RUM_ENDPOINT ?? "") : "";

/** 将本地运行态与编译期 TCODE_ENV 映射为 ARMS 控制台识别的上报环境标签 */
export function mapTCodeEnvToArmsRumEnv(runtimeEnv: TCodeRuntimeEnv): ArmsRumEnv {
  return runtimeEnv !== "development" && TCODE_ENV === "production" ? "prod" : "local";
}
/** Main 提供的真实 Electron 宿主版本；独立 Agent 仅用于内网插件兼容选择，不作为授权。 */
export const TCODE_HOST_ELECTRON_VERSION_ENV = "TCODE_HOST_ELECTRON_VERSION";
/** 消费方明确支持CUA终态原因字段；仅作旧strict消息形状协商，不作为授权。 */
export const TCODE_CUA_TERMINATION_REASON_SUPPORTED_ENV = "TCODE_CUA_TERMINATION_REASON_SUPPORTED";
/** 由新消费方最后注入，旧strict解析端默认不接收物理Runtime代际字段。 */
export const TCODE_CUA_RUNTIME_LIFECYCLE_SUPPORTED_ENV = "TCODE_CUA_RUNTIME_LIFECYCLE_SUPPORTED";
