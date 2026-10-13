import {
  TCODE_AGENT_PROVIDER,
  TCODE_AGENT_PROVIDER_LABEL,
  type TCodeProvider,
} from "@tcode/shared";

export const TCODE_AGENT_PROVIDERS: TCodeProvider[] = [TCODE_AGENT_PROVIDER];

export const TCODE_AGENT_PROVIDER_LABELS: Record<TCodeProvider, string> = {
  glm: TCODE_AGENT_PROVIDER_LABEL,
};

export function supportsTCodeSessionFork(provider: TCodeProvider): boolean {
  void provider;
  // 功能开关：fork 入口恢复对所有 TCode provider 开放；实际可操作性仍由 task 状态、
  // assistant 目标和运行中保护 guard 控制，避免把 active/failed 分支暴露为可 fork。
  return true;
}

export function shouldHideTCodeSessionForkAction(provider: TCodeProvider): boolean {
  return !supportsTCodeSessionFork(provider);
}
