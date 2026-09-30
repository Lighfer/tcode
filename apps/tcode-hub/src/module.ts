/**
 * tcode-hub 模块清单：内网单进程服务，向 TCode 客户端提供原本由官方云端承担的能力
 * （客户端配置与场景模板、插件市场、会话分享、内置模型目录、更新源与远程运行时资产）。
 * 依赖声明与 architecture-policy.yaml 保持一致；服务端运行时不依赖任何其它工作区包，
 * 与客户端的对接仅通过 HTTP 接口约定，对外只暴露 contract.ts。
 */
export const tcodeHubModule = {
  id: "tcode-hub",
  requires: [],
  provides: ["intranet-hub"],
  publicEntrypoints: ["contract.ts"],
} as const;
