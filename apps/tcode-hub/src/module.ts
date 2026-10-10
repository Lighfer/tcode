/**
 * tcode-hub 模块清单：内网单进程服务，向 TCode 客户端提供原本由官方云端承担的能力
 * （客户端配置与场景模板、插件与技能市场、会话分享、更新源与远程运行时资产）。
 * 依赖声明与 architecture-policy.yaml 保持一致；模型参数复用 shared 的纯数据合同，
 * 不依赖客户端运行时；与客户端通过 HTTP 对接，对外只暴露 contract.ts。
 */
export const tcodeHubModule = {
  id: "tcode-hub",
  requires: ["shared"],
  provides: ["intranet-hub"],
  publicEntrypoints: ["contract.ts"],
} as const;
