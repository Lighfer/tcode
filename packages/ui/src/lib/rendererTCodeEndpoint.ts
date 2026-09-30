import {
  buildRuntimeTCodeEndpointUrls,
  TCODE_ENV,
  type RuntimeTCodeEndpointEnv,
} from "@tcode/shared";

interface RendererImportMetaEnv {
  VITE_TCODE_BASE_URL?: string;
  VITE_TCODE_ENDPOINT_ORIGIN?: string;
}

function readRendererImportMetaEnv(): RendererImportMetaEnv {
  return ((import.meta as ImportMeta & { env?: RendererImportMetaEnv }).env ??
    {}) as RendererImportMetaEnv;
}

function createRendererTCodeEndpointEnv(
  env: RendererImportMetaEnv = readRendererImportMetaEnv(),
): RuntimeTCodeEndpointEnv {
  return {
    TCODE_ENV,
    // UI 侧的 zcode-plan 占位 provider 以前只看 TCODE_ENV，
    // 没有消费 Vite 注入的 base url，导致自定义测试域名时 renderer 和 host/service 可能不一致。
    TCODE_BASE_URL: env.VITE_TCODE_BASE_URL,
    TCODE_ENDPOINT_ORIGIN: env.VITE_TCODE_ENDPOINT_ORIGIN,
  };
}

export const RENDERER_TCODE_ENDPOINT_URLS = buildRuntimeTCodeEndpointUrls(
  createRendererTCodeEndpointEnv(),
);
