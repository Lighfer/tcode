import {
  isRemoteWorkspaceIdentity,
  TCODE_CUA_TERMINATION_REASON_SUPPORTED_ENV,
  TCODE_CUA_RUNTIME_LIFECYCLE_SUPPORTED_ENV,
} from "@tcode/shared";

/** 本地消费方支持的新字段能力放在用户环境之后；未接入的远端保留旧wire形状。 */
export function computerUseOperationSidebandEnv(
  workspaceIdentity?: string,
): Record<string, string> {
  const supported = workspaceIdentity && isRemoteWorkspaceIdentity(workspaceIdentity) ? "" : "1";
  return {
    [TCODE_CUA_TERMINATION_REASON_SUPPORTED_ENV]: supported,
    [TCODE_CUA_RUNTIME_LIFECYCLE_SUPPORTED_ENV]: supported,
  };
}
