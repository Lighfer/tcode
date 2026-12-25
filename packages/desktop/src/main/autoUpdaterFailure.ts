import type { ElectronReleaseChannel, PostUpdateReleaseNotesPayload } from "@tcode/shared";

/** 更新失败归类只依赖菜单状态与下载上下文，独立于 Electron 运行时，便于验证失败路径。 */
export interface AutoUpdateFailureDownload {
  version: string | undefined;
  releaseNotes: PostUpdateReleaseNotesPayload | null;
  channel: ElectronReleaseChannel;
}

type AutoUpdateFailureMenuState =
  | {
      kind: "download-progress";
      version?: string;
      releaseNotes?: PostUpdateReleaseNotesPayload;
      channel?: ElectronReleaseChannel;
    }
  | {
      kind: "idle" | "checking" | "update-available" | "update-downloaded";
      version?: string;
      releaseNotes?: PostUpdateReleaseNotesPayload;
      channel?: ElectronReleaseChannel;
    };

export interface AutoUpdateFailureContext {
  menuState: AutoUpdateFailureMenuState;
  downloadingUpdateVersion: string | null;
  downloadingUpdateReleaseNotes: PostUpdateReleaseNotesPayload | null;
  downloadingUpdateChannel: ElectronReleaseChannel | null;
  availableUpdateChannel: ElectronReleaseChannel;
  hasDownloadCancellation: boolean;
}

/**
 * 只有正在下载或已进入下载取消收口时才按下载失败恢复目标。
 * 已经展示的 update-available 不是下载上下文，不能借此触发下载失败复查。
 */
export function resolveAutoUpdateFailureDownload(
  context: AutoUpdateFailureContext,
): AutoUpdateFailureDownload | null {
  if (context.menuState.kind === "download-progress") {
    return {
      version: context.downloadingUpdateVersion ?? context.menuState.version,
      releaseNotes: context.downloadingUpdateReleaseNotes ?? context.menuState.releaseNotes ?? null,
      channel:
        context.downloadingUpdateChannel ??
        context.menuState.channel ??
        context.availableUpdateChannel,
    };
  }
  if (context.hasDownloadCancellation && context.downloadingUpdateVersion) {
    return {
      version: context.downloadingUpdateVersion,
      releaseNotes: context.downloadingUpdateReleaseNotes ?? null,
      channel: context.downloadingUpdateChannel ?? context.availableUpdateChannel,
    };
  }
  return null;
}

/** 已有可见目标的检查失败保留当前目标，不按下载失败或强制更新路径重写菜单。 */
export function shouldPreserveVisibleTargetOnCheckFailure(input: {
  source: string;
  hasVisibleTarget: boolean;
  forceAutoUpdateActive: boolean;
}): boolean {
  return (
    input.source.endsWith("check failed") && input.hasVisibleTarget && !input.forceAutoUpdateActive
  );
}

export interface AutoUpdateFailurePlanInput extends AutoUpdateFailureContext {
  source: string;
  readyUpdateVersion: string | null;
  forceAutoUpdateActive: boolean;
  isDevSquirrelReadyError: boolean;
}

export interface AutoUpdateFailurePlan {
  disposition: "ignore-dev-squirrel-ready" | "preserve-visible-target" | "recover";
  failedDownload: AutoUpdateFailureDownload | null;
  failedReadyVersion: string | null;
  restoredAvailable: AutoUpdateFailureDownload | null;
  clearReady: boolean;
  clearAvailable: boolean;
  clearDownloading: boolean;
  shouldNotifyError: boolean;
  shouldRecheckAfterDownload: boolean;
  nextMenuKind: "unchanged" | "dev-ready" | "idle" | "update-available" | "update-downloaded";
}

/**
 * 计算一次更新失败后的状态迁移。调用方只负责按计划执行清理、菜单更新与通知，
 * 保证检查失败、下载失败、ready 失败和强制更新分支的先后顺序一致。
 */
export function planAutoUpdateFailure(input: AutoUpdateFailurePlanInput): AutoUpdateFailurePlan {
  const failedDownload = resolveAutoUpdateFailureDownload(input);
  const failedReadyVersion =
    input.menuState.kind === "update-downloaded" ? input.readyUpdateVersion : null;
  if (
    input.menuState.kind === "update-downloaded" &&
    input.readyUpdateVersion &&
    input.isDevSquirrelReadyError
  ) {
    return {
      disposition: "ignore-dev-squirrel-ready",
      failedDownload,
      failedReadyVersion,
      restoredAvailable: null,
      clearReady: false,
      clearAvailable: false,
      clearDownloading: false,
      shouldNotifyError: false,
      shouldRecheckAfterDownload: false,
      nextMenuKind: "dev-ready",
    };
  }
  if (
    shouldPreserveVisibleTargetOnCheckFailure({
      source: input.source,
      hasVisibleTarget:
        input.menuState.kind === "update-available" || input.menuState.kind === "update-downloaded",
      forceAutoUpdateActive: input.forceAutoUpdateActive,
    })
  ) {
    return {
      disposition: "preserve-visible-target",
      failedDownload,
      failedReadyVersion,
      restoredAvailable: null,
      clearReady: false,
      clearAvailable: false,
      clearDownloading: false,
      shouldNotifyError: true,
      shouldRecheckAfterDownload: false,
      nextMenuKind: "unchanged",
    };
  }
  // 清理 ready 后 readyUpdateVersion 已为空，因此下载失败优先恢复 update-available。
  const restoredAvailable =
    failedDownload?.version && !input.forceAutoUpdateActive ? failedDownload : null;
  const remainingReadyVersion = failedReadyVersion ? null : input.readyUpdateVersion;
  return {
    disposition: "recover",
    failedDownload,
    failedReadyVersion,
    restoredAvailable,
    clearReady: failedReadyVersion !== null,
    clearAvailable: true,
    clearDownloading: true,
    shouldNotifyError: true,
    shouldRecheckAfterDownload: Boolean(failedDownload) && !input.forceAutoUpdateActive,
    nextMenuKind: restoredAvailable
      ? "update-available"
      : remainingReadyVersion
        ? "update-downloaded"
        : "idle",
  };
}

export interface AutoUpdateFailurePlanEffects {
  onIgnoreDevSquirrelReady?(failedReadyVersion: string): void;
  logError?(): void;
  onPreserveVisibleTarget?(): void;
  clearReady?(failedReadyVersion: string): void;
  clearAvailable?(): void;
  clearDownloading?(): void;
  restoreAvailable?(download: AutoUpdateFailureDownload): void;
  applyNextMenuKind?(
    kind: AutoUpdateFailurePlan["nextMenuKind"],
    failedReadyVersion: string | null,
  ): void;
  notifyError?(): void;
  recheckAfterDownload?(): void;
  recoverFailedInstall?(): void;
}

/**
 * 按固定顺序执行更新失败计划：清理 ready/可用/下载状态、恢复可见目标、更新菜单、通知并安排复查。
 * 把顺序留在纯函数中，调用方只负责连接真实状态和副作用，避免分支重排导致弹窗或缓存错乱。
 */
export function executeAutoUpdateFailurePlan(
  plan: AutoUpdateFailurePlan,
  effects: AutoUpdateFailurePlanEffects,
): void {
  if (plan.disposition === "ignore-dev-squirrel-ready" && plan.failedReadyVersion) {
    effects.onIgnoreDevSquirrelReady?.(plan.failedReadyVersion);
    return;
  }
  effects.logError?.();
  if (plan.disposition === "preserve-visible-target") {
    effects.onPreserveVisibleTarget?.();
    return;
  }
  if (plan.clearReady && plan.failedReadyVersion) {
    effects.clearReady?.(plan.failedReadyVersion);
  }
  if (plan.clearAvailable) effects.clearAvailable?.();
  if (plan.clearDownloading) effects.clearDownloading?.();
  if (plan.restoredAvailable?.version) {
    effects.restoreAvailable?.(plan.restoredAvailable);
  } else {
    effects.applyNextMenuKind?.(plan.nextMenuKind, plan.failedReadyVersion);
  }
  if (plan.shouldNotifyError) effects.notifyError?.();
  if (plan.shouldRecheckAfterDownload) effects.recheckAfterDownload?.();
  effects.recoverFailedInstall?.();
}
