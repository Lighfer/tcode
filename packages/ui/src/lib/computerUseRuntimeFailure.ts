// 电脑控制运行时失败原因 → 本地化文案的映射。
// 约定见 settings/computerUseRuntimeStatus.spec.md：界面只按 Host 返回的原因码选文案，
// 未知原因码或缺少所需版本事实时退回通用说明，不展示任何原始异常内容。
import type { ComputerUseRuntimeFailureView } from "@tcode/services";

interface ComputerUseRuntimeFailureDescription {
  /** 文案键；对应的中英文文案在 i18n locales 中。 */
  readonly id: string;
  /** 文案占位符的值（版本事实）。 */
  readonly values?: Readonly<Record<string, string>>;
}

/** 不需要版本事实的原因码；键显式写出，便于全文检索文案是否仍被使用。 */
const PLAIN_REASON_IDS = {
  platform_unsupported: "settings.computerUse.runtime.reason.platform_unsupported",
  package_unavailable: "settings.computerUse.runtime.reason.package_unavailable",
  package_invalid: "settings.computerUse.runtime.reason.package_invalid",
  manifest_incompatible: "settings.computerUse.runtime.reason.manifest_incompatible",
  integrity_failed: "settings.computerUse.runtime.reason.integrity_failed",
  version_mismatch: "settings.computerUse.runtime.reason.version_mismatch",
} as const;

const UNKNOWN_REASON: ComputerUseRuntimeFailureDescription = {
  id: "settings.computerUse.runtime.reason.unknown",
};

export function describeComputerUseRuntimeFailure(
  failure: ComputerUseRuntimeFailureView,
): ComputerUseRuntimeFailureDescription {
  const details = failure.details;
  if (failure.code === "client_version_unsupported") {
    const pluginVersion = details?.pluginVersion;
    const minimumClientVersion = details?.minimumClientVersion;
    return pluginVersion && minimumClientVersion
      ? {
          id: "settings.computerUse.runtime.reason.client_version_unsupported",
          values: { pluginVersion, minimumClientVersion },
        }
      : UNKNOWN_REASON;
  }
  if (failure.code === "electron_incompatible") {
    const pluginVersion = details?.pluginVersion;
    const requiredElectronVersion = details?.requiredElectronVersion;
    return pluginVersion && requiredElectronVersion
      ? {
          id: "settings.computerUse.runtime.reason.electron_incompatible",
          values: { pluginVersion, requiredElectronVersion },
        }
      : UNKNOWN_REASON;
  }
  // 原因码来自 Host，可能比本界面更新；只认自有键，避免原型链上的名字被当成原因码。
  if (Object.hasOwn(PLAIN_REASON_IDS, failure.code)) {
    return { id: PLAIN_REASON_IDS[failure.code as keyof typeof PLAIN_REASON_IDS] };
  }
  return UNKNOWN_REASON;
}
