import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

export function verifyNormalizedManifestFixture({
  appBuilderLibDir,
  desktopDir,
  failureCompileArgs,
  fixturePath,
  installerNshPath,
  legacySelfUninstaller,
  makensisPath,
  nsisDir,
  nsisResourcesDir,
  tempRoot,
  workspaceDir,
}) {
  // 验证正斜杠清单项、重复项覆盖备份、安装目录尾随反斜杠与越界项校验后再写入清理清单。
  const normRemoveOutput = join(tempRoot, "normalized-remove.exe");
  const normRemoveInstallDir = join(tempRoot, "normalized-remove");
  execFileSync(
    makensisPath,
    [
      "/V2",
      "/INPUTCHARSET",
      "UTF8",
      `/DNSIS_INCLUDE_DIR=${resolve(nsisDir, "Include")}`,
      `/DELECTRON_BUILDER_NSIS_INCLUDE_DIR=${resolve(appBuilderLibDir, "templates/nsis/include")}`,
      `/DNSIS_PLUGIN_DIR=${resolve(nsisResourcesDir, "plugins/x86-unicode")}`,
      `/DTCODE_INSTALLER_NSH=${installerNshPath}`,
      `/DTCODE_INSTALLER_PROCESS_HELPER=${resolve(desktopDir, `bundled-tools/win32-${process.arch}/runtime-host/tcode-installer-process-helper.exe`)}`,
      `/DFIXTURE_EXE=${fixturePath}`,
      `/DOUTPUT_FILE=${normRemoveOutput}`,
      "/DBUILD_UNINSTALLER",
      "/DNORMALIZED_SLASH_DUPLICATE",
      "/DTRAILING_INSTDIR_SLASH",
      fixturePath,
    ],
    { cwd: workspaceDir, encoding: "utf-8", stdio: ["ignore", "pipe", "pipe"] },
  );
  execFileSync(normRemoveOutput, ["/S", `/D=${normRemoveInstallDir}`], { encoding: "utf-8" });
  if (
    existsSync(join(normRemoveInstallDir, "owned-by-tcode.txt")) ||
    existsSync(join(normRemoveInstallDir, "nested", "owned-slash.txt"))
  ) {
    throw new Error(
      "normalized-remove: forward-slash or trailing-backslash cleanup skipped owned files",
    );
  }
  if (readFileSync(join(normRemoveInstallDir, "user-data.txt"), "utf8") !== "keep me") {
    throw new Error("normalized-remove: unrelated file was modified");
  }

  const normBackupOutput = join(tempRoot, "normalized-backup.exe");
  const normBackupInstallDir = join(tempRoot, "normalized-backup");
  const normBackupLog = join(tempRoot, "normalized-backup-installer.log");
  const normBackupArgs = failureCompileArgs.filter(
    (arg) =>
      arg !== "/DBUILD_UNINSTALLER" &&
      arg !== "/DFAIL_DELETE" &&
      arg !== "/WX" &&
      !arg.startsWith("/DOUTPUT_FILE=") &&
      arg !== fixturePath,
  );
  normBackupArgs.push(
    `/DOUTPUT_FILE=${normBackupOutput}`,
    "/DRECOVERY_TEST",
    "/DSELF_MANIFEST",
    "/DNORMALIZED_SLASH_DUPLICATE",
    "/DTRAILING_INSTDIR_SLASH",
    `/DTCODE_INSTALLER_DEFAULT_LOG_PATH=${normBackupLog}`,
    `/DOLD_CLEANUP_EXE=${legacySelfUninstaller}`,
    fixturePath,
  );
  execFileSync(makensisPath, normBackupArgs, { cwd: workspaceDir, encoding: "utf8" });
  execFileSync(normBackupOutput, ["/S", `/D=${normBackupInstallDir}`], { encoding: "utf8" });
  const normBackupLogText = readFileSync(normBackupLog, "utf8");
  if (!normBackupLogText.includes("cleanup-backup-completed failed=0")) {
    throw new Error(
      `normalized-backup: duplicate entry or trailing slash broke backup: ${normBackupLogText}`,
    );
  }
  const rewrittenManifest = readFileSync(
    join(normBackupInstallDir, "rewritten-manifest.txt"),
    "utf8",
  );
  if (!rewrittenManifest.includes("nested\\owned-slash.txt\r\n")) {
    throw new Error(
      `normalized-backup: normalized slash path missing from rewritten manifest: ${rewrittenManifest}`,
    );
  }
  if (rewrittenManifest.includes("user-data.txt")) {
    throw new Error(
      `normalized-backup: out-of-bounds entry leaked into rewritten manifest: ${rewrittenManifest}`,
    );
  }
  assert.ok(
    !existsSync(join(normBackupInstallDir, "nested", "owned-slash.txt")) &&
      !existsSync(join(normBackupInstallDir, "owned-by-tcode.txt")) &&
      readFileSync(join(normBackupInstallDir, "user-data.txt"), "utf8") === "keep me",
    "normalized-backup: post-backup cleanup state mismatch",
  );
}
