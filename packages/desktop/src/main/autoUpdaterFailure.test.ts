import assert from "node:assert/strict";
import test from "node:test";
import {
  executeAutoUpdateFailurePlan,
  planAutoUpdateFailure,
  resolveAutoUpdateFailureDownload,
  shouldPreserveVisibleTargetOnCheckFailure,
} from "./autoUpdaterFailure.js";

test("检查失败保留已可见更新目标，不把 update-available 归为下载失败", () => {
  assert.equal(
    shouldPreserveVisibleTargetOnCheckFailure({
      source: "poll check failed",
      hasVisibleTarget: true,
      forceAutoUpdateActive: false,
    }),
    true,
  );
  assert.equal(
    shouldPreserveVisibleTargetOnCheckFailure({
      source: "manual check failed",
      hasVisibleTarget: true,
      forceAutoUpdateActive: false,
    }),
    true,
  );
  assert.equal(
    resolveAutoUpdateFailureDownload({
      menuState: { kind: "update-available" },
      downloadingUpdateVersion: null,
      downloadingUpdateReleaseNotes: null,
      downloadingUpdateChannel: null,
      availableUpdateChannel: "stable",
      hasDownloadCancellation: false,
    }),
    null,
  );
});

test("下载中、下载后取消或强制更新不被误判为可见目标的普通检查失败", () => {
  assert.deepEqual(
    resolveAutoUpdateFailureDownload({
      menuState: {
        kind: "download-progress",
        version: "0.0.23",
        channel: "preview",
      },
      downloadingUpdateVersion: null,
      downloadingUpdateReleaseNotes: null,
      downloadingUpdateChannel: null,
      availableUpdateChannel: "stable",
      hasDownloadCancellation: false,
    }),
    { version: "0.0.23", releaseNotes: null, channel: "preview" },
  );
  assert.deepEqual(
    resolveAutoUpdateFailureDownload({
      menuState: { kind: "update-available" },
      downloadingUpdateVersion: "0.0.24",
      downloadingUpdateReleaseNotes: null,
      downloadingUpdateChannel: null,
      availableUpdateChannel: "stable",
      hasDownloadCancellation: true,
    }),
    { version: "0.0.24", releaseNotes: null, channel: "stable" },
  );
  assert.equal(
    shouldPreserveVisibleTargetOnCheckFailure({
      source: "poll check failed",
      hasVisibleTarget: true,
      forceAutoUpdateActive: true,
    }),
    false,
  );
});

test("更新失败状态机：检查失败保留可见目标，强制更新不走保留分支", () => {
  const base = {
    source: "poll check failed",
    menuState: { kind: "update-available" as const },
    readyUpdateVersion: null,
    downloadingUpdateVersion: null,
    downloadingUpdateReleaseNotes: null,
    downloadingUpdateChannel: null,
    availableUpdateChannel: "stable" as const,
    hasDownloadCancellation: false,
    isDevSquirrelReadyError: false,
  };
  const preserved = planAutoUpdateFailure({ ...base, forceAutoUpdateActive: false });
  assert.equal(preserved.disposition, "preserve-visible-target");
  assert.equal(preserved.clearAvailable, false);
  assert.equal(preserved.clearDownloading, false);
  assert.equal(preserved.clearReady, false);
  assert.equal(preserved.shouldRecheckAfterDownload, false);
  assert.equal(preserved.nextMenuKind, "unchanged");
  assert.equal(preserved.shouldNotifyError, true);

  const forced = planAutoUpdateFailure({ ...base, forceAutoUpdateActive: true });
  assert.equal(forced.disposition, "recover");
  assert.equal(forced.clearAvailable, true);
  assert.equal(forced.clearDownloading, true);
  assert.equal(forced.shouldRecheckAfterDownload, false);
  assert.equal(forced.nextMenuKind, "idle");
});

test("更新失败状态机：下载失败恢复 update-available 并排队一次复查", () => {
  const plan = planAutoUpdateFailure({
    source: "download failed",
    menuState: {
      kind: "download-progress",
      version: "0.0.23",
      channel: "preview",
    },
    readyUpdateVersion: null,
    downloadingUpdateVersion: null,
    downloadingUpdateReleaseNotes: null,
    downloadingUpdateChannel: null,
    availableUpdateChannel: "stable",
    hasDownloadCancellation: false,
    forceAutoUpdateActive: false,
    isDevSquirrelReadyError: false,
  });
  assert.equal(plan.disposition, "recover");
  assert.deepEqual(plan.failedDownload, {
    version: "0.0.23",
    releaseNotes: null,
    channel: "preview",
  });
  assert.deepEqual(plan.restoredAvailable, plan.failedDownload);
  assert.equal(plan.clearAvailable, true);
  assert.equal(plan.clearDownloading, true);
  assert.equal(plan.clearReady, false);
  assert.equal(plan.shouldRecheckAfterDownload, true);
  assert.equal(plan.shouldNotifyError, true);
  assert.equal(plan.nextMenuKind, "update-available");
});

test("更新失败状态机：ready staging 失败清理 ready，开发态 Squirrel 错误按条件忽略", () => {
  const readyBase = {
    source: "ready staging failed",
    menuState: { kind: "update-downloaded" as const },
    readyUpdateVersion: "0.0.24",
    downloadingUpdateVersion: null,
    downloadingUpdateReleaseNotes: null,
    downloadingUpdateChannel: null,
    availableUpdateChannel: "stable" as const,
    hasDownloadCancellation: false,
    forceAutoUpdateActive: false,
  };
  const cleared = planAutoUpdateFailure({ ...readyBase, isDevSquirrelReadyError: false });
  assert.equal(cleared.disposition, "recover");
  assert.equal(cleared.clearReady, true);
  assert.equal(cleared.failedReadyVersion, "0.0.24");
  assert.equal(cleared.restoredAvailable, null);
  assert.equal(cleared.nextMenuKind, "idle");
  assert.equal(cleared.shouldRecheckAfterDownload, false);

  const devIgnored = planAutoUpdateFailure({ ...readyBase, isDevSquirrelReadyError: true });
  assert.equal(devIgnored.disposition, "ignore-dev-squirrel-ready");
  assert.equal(devIgnored.clearReady, false);
  assert.equal(devIgnored.shouldNotifyError, false);
  assert.equal(devIgnored.nextMenuKind, "dev-ready");

  const cancelledDownloadThenReadyFailure = planAutoUpdateFailure({
    ...readyBase,
    downloadingUpdateVersion: "0.0.24",
    hasDownloadCancellation: true,
    isDevSquirrelReadyError: false,
  });
  assert.equal(cancelledDownloadThenReadyFailure.clearReady, true);
  assert.equal(cancelledDownloadThenReadyFailure.restoredAvailable?.version, "0.0.24");
  assert.equal(cancelledDownloadThenReadyFailure.nextMenuKind, "update-available");
  assert.equal(cancelledDownloadThenReadyFailure.shouldRecheckAfterDownload, true);
});

test("更新失败计划按固定顺序执行清理、菜单恢复、通知、复查与安装恢复", () => {
  const base = {
    source: "download update failed",
    menuState: { kind: "download-progress" as const, version: "0.0.24" },
    readyUpdateVersion: null,
    downloadingUpdateVersion: "0.0.24",
    downloadingUpdateReleaseNotes: null,
    downloadingUpdateChannel: "stable" as const,
    availableUpdateChannel: "stable" as const,
    hasDownloadCancellation: false,
    forceAutoUpdateActive: false,
    isDevSquirrelReadyError: false,
  };
  const collect = (options: { failedInstall?: boolean } = {}) => {
    const calls: string[] = [];
    const effects = {
      onIgnoreDevSquirrelReady: (version: string) => calls.push(`ignore:${version}`),
      logError: () => calls.push("logError"),
      onPreserveVisibleTarget: () => calls.push("preserveVisibleTarget"),
      clearReady: (version: string) => calls.push(`clearReady:${version}`),
      clearAvailable: () => calls.push("clearAvailable"),
      clearDownloading: () => calls.push("clearDownloading"),
      restoreAvailable: (download: { version?: string }) =>
        calls.push(`restoreAvailable:${download.version ?? ""}`),
      applyNextMenuKind: (kind: string) => calls.push(`nextMenu:${kind}`),
      notifyError: () => calls.push("notifyError"),
      recheckAfterDownload: () => calls.push("recheckAfterDownload"),
      ...(options.failedInstall
        ? { recoverFailedInstall: () => calls.push("recoverFailedInstall") }
        : {}),
    };
    return { calls, effects };
  };

  const download = collect({ failedInstall: true });
  executeAutoUpdateFailurePlan(planAutoUpdateFailure(base), download.effects);
  assert.deepEqual(download.calls, [
    "logError",
    "clearAvailable",
    "clearDownloading",
    "restoreAvailable:0.0.24",
    "notifyError",
    "recheckAfterDownload",
    "recoverFailedInstall",
  ]);

  const preserve = collect();
  executeAutoUpdateFailurePlan(
    planAutoUpdateFailure({
      ...base,
      source: "manual check failed",
      menuState: { kind: "update-available", version: "0.0.24" },
      downloadingUpdateVersion: null,
    }),
    preserve.effects,
  );
  assert.deepEqual(preserve.calls, ["logError", "preserveVisibleTarget"]);

  const ready = collect();
  executeAutoUpdateFailurePlan(
    planAutoUpdateFailure({
      ...base,
      source: "ready staging failed",
      menuState: { kind: "update-downloaded" },
      readyUpdateVersion: "0.0.24",
      downloadingUpdateVersion: null,
    }),
    ready.effects,
  );
  assert.deepEqual(ready.calls, [
    "logError",
    "clearReady:0.0.24",
    "clearAvailable",
    "clearDownloading",
    "nextMenu:idle",
    "notifyError",
  ]);

  const devReady = collect();
  executeAutoUpdateFailurePlan(
    planAutoUpdateFailure({
      ...base,
      source: "ready staging failed",
      menuState: { kind: "update-downloaded" },
      readyUpdateVersion: "0.0.24",
      downloadingUpdateVersion: null,
      isDevSquirrelReadyError: true,
    }),
    devReady.effects,
  );
  assert.deepEqual(devReady.calls, ["ignore:0.0.24"]);
});
