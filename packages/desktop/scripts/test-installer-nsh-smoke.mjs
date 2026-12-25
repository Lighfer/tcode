import { execFileSync, spawn, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const scriptDir = dirname(fileURLToPath(import.meta.url));
const desktopDir = resolve(scriptDir, "..");
const workspaceDir = resolve(desktopDir, "../..");
const fixturePath = resolve(scriptDir, "fixtures/installer-nsh-smoke.nsi");
const installerNshPath = resolve(desktopDir, "build/installer.nsh");
const appBuilderLibDir = dirname(require.resolve("app-builder-lib/package.json"));
const { getBinFromUrl } = require(resolve(appBuilderLibDir, "out/binDownload.js"));

const NSIS_CHECKSUM =
  "VKMiizYdmNdJOWpRGz4trl4lD++BvYP2irAXpMilheUP0pc93iKlWAoP843Vlraj8YG19CVn0j+dCo/hURz9+Q==";
const NSIS_RESOURCES_CHECKSUM =
  "Dqd6g+2buwwvoG1Vyf6BHR1b+25QMmPcwZx40atOT57gH27rkjOei1L0JTldxZu4NFoEmW4kJgZ3DlSWVON3+Q==";

function normalizeWindowsPath(value) {
  return resolve(value).replaceAll("/", "\\").toLowerCase();
}

function readInstallerLog(logPath) {
  const content = readFileSync(logPath);
  if (content.length >= 2 && content[0] === 0xff && content[1] === 0xfe) {
    return content.subarray(2).toString("utf16le");
  }
  return content.toString("utf8");
}

function assertInstallerLog(logPath, mode, role = "outer") {
  if (!existsSync(logPath)) {
    throw new Error(`installer log was not created: ${logPath}`);
  }
  const log = readInstallerLog(logPath);
  for (const marker of [
    `installer-process-started role=${role}`,
    `installer-initialized mode=${mode}`,
    "install-started",
    "cleanup-started",
    "cleanup-completed",
    "extract-started",
    "extract-completed",
    "shortcuts-started",
    "shortcuts-completed",
    "install-finalization-started",
    "install-completed",
  ]) {
    if (!log.includes(marker)) {
      throw new Error(`installer log is missing ${marker}: ${log}`);
    }
  }
  if (!/\[pid=[1-9]\d*\]/.test(log)) {
    throw new Error(`installer log is missing a positive PID: ${log}`);
  }
}

function readShortcutProperty(shortcutPath, propertyName) {
  const propertyExpression = {
    arguments: "$shortcut.Arguments",
    targetPath: "$shortcut.TargetPath",
  }[propertyName];
  if (!propertyExpression) {
    throw new Error(`Unsupported shortcut property: ${propertyName}`);
  }

  const command = [
    "$shell = New-Object -ComObject WScript.Shell",
    "$shortcut = $shell.CreateShortcut($env:TCODE_SHORTCUT_PATH)",
    `[Console]::Out.Write(${propertyExpression})`,
  ].join("; ");
  return execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", command], {
    encoding: "utf-8",
    env: { ...process.env, TCODE_SHORTCUT_PATH: shortcutPath },
  }).trim();
}

function compileFixture({
  makensisPath,
  nsisDir,
  nsisResourcesDir,
  outputPath,
  shortcutState,
  defaultLogPath,
  elevatedLogPath,
  forceElevatedInner = false,
  buildUninstaller = false,
}) {
  const args = [
    "/V2",
    "/INPUTCHARSET",
    "UTF8",
    ...(buildUninstaller ? ["/WX", "/DBUILD_UNINSTALLER"] : []),
    `/DNSIS_INCLUDE_DIR=${resolve(nsisDir, "Include")}`,
    `/DELECTRON_BUILDER_NSIS_INCLUDE_DIR=${resolve(appBuilderLibDir, "templates/nsis/include")}`,
    `/DNSIS_PLUGIN_DIR=${resolve(nsisResourcesDir, "plugins/x86-unicode")}`,
    `/DTCODE_INSTALLER_NSH=${installerNshPath}`,
    `/DTCODE_INSTALLER_PROCESS_HELPER=${resolve(desktopDir, `bundled-tools/win32-${process.arch}/runtime-host/tcode-installer-process-helper.exe`)}`,
    `/DFIXTURE_EXE=${process.env.ComSpec ?? "C:\\Windows\\System32\\cmd.exe"}`,
    `/DOUTPUT_FILE=${outputPath}`,
    `/DDEFAULT_LOG_PATH=${defaultLogPath}`,
    `/DELEVATED_LOG_PATH=${elevatedLogPath}`,
    ...(forceElevatedInner ? ["/DFORCE_ELEVATED_INNER"] : []),
    ...(shortcutState !== "deleted" ? ["/DPRECREATE_SHORTCUTS"] : []),
    ...(shortcutState === "stale" ? ["/DSTALE_SHORTCUTS"] : []),
    fixturePath,
  ];
  execFileSync(makensisPath, args, {
    cwd: workspaceDir,
    encoding: "utf-8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}

function runFixture(installerPath, installDir, customLogPath) {
  const args = ["/S"];
  if (customLogPath) args.push(`/LOG=${customLogPath}`);
  args.push(`/D=${installDir}`);
  execFileSync(installerPath, args, {
    encoding: "utf-8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}

function startFileLock(filePath) {
  const child = spawn(
    "powershell.exe",
    [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      [
        "$ErrorActionPreference = 'Stop'",
        "$stream = [System.IO.File]::Open($env:TCODE_LOCK_FILE, [System.IO.FileMode]::Open, [System.IO.FileAccess]::Read, [System.IO.FileShare]::None)",
        "[Console]::Out.WriteLine('LOCKED')",
        "[Console]::Out.Flush()",
        "[void][Console]::In.ReadLine()",
        "$stream.Dispose()",
      ].join("; "),
    ],
    {
      env: { ...process.env, TCODE_LOCK_FILE: filePath },
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    },
  );
  return new Promise((resolve, reject) => {
    let stdout = "";
    let stderr = "";
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill();
      reject(new Error(`timed out locking file ${filePath}: ${stderr}`));
    }, 10_000);
    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString("utf8");
      if (settled || !stdout.includes("LOCKED")) return;
      settled = true;
      clearTimeout(timer);
      resolve({
        async release() {
          child.stdin.end("\n");
          await new Promise((releaseResolve) => {
            const releaseTimer = setTimeout(() => {
              child.kill();
              releaseResolve();
            }, 5_000);
            child.once("exit", () => {
              clearTimeout(releaseTimer);
              releaseResolve();
            });
            if (child.exitCode !== null) {
              clearTimeout(releaseTimer);
              releaseResolve();
            }
          });
        },
      });
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString("utf8");
    });
    child.on("error", (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(error);
    });
    child.on("exit", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new Error(`file lock exited early (${String(code)}): ${stderr}`));
    });
  });
}

async function main() {
  if (process.platform !== "win32") {
    process.stdout.write("[installer-nsh-smoke] skipped: Windows only\n");
    return;
  }

  const [nsisDir, nsisResourcesDir] = await Promise.all([
    getBinFromUrl("nsis-3.0.4.1", "nsis-3.0.4.1.7z", NSIS_CHECKSUM),
    getBinFromUrl("nsis-resources-3.4.1", "nsis-resources-3.4.1.7z", NSIS_RESOURCES_CHECKSUM),
  ]);
  const makensisPath = resolve(nsisDir, "makensis.exe");
  const tempRoot = mkdtempSync(join(realpathSync.native(tmpdir()), "tcode-installer-nsh-smoke-"));

  try {
    const uninstallerFixturePath = join(tempRoot, "uninstaller-fixture.exe");
    compileFixture({
      makensisPath,
      nsisDir,
      nsisResourcesDir,
      outputPath: uninstallerFixturePath,
      shortcutState: "deleted",
      defaultLogPath: join(tempRoot, "uninstaller-default.log"),
      elevatedLogPath: join(tempRoot, "uninstaller-elevated.log"),
      buildUninstaller: true,
    });
    const normalUninstallDir = join(tempRoot, "normal-uninstall");
    mkdirSync(normalUninstallDir, { recursive: true });
    writeFileSync(
      join(normalUninstallDir, ".tcode-install-manifest"),
      "TCode.exe\r\nlaunch-link.txt\r\n.tcode-install-manifest\r\n",
      "utf8",
    );
    runFixture(uninstallerFixturePath, normalUninstallDir);
    if (existsSync(normalUninstallDir)) {
      throw new Error("normal uninstall left the installation directory behind");
    }

    // 缺少所有权清单时普通卸载必须失败退出并保留文件，不能按猜测路径删除用户数据。
    const missingManifestDir = join(tempRoot, "missing-manifest-uninstall");
    const missingManifestResult = spawnSync(
      uninstallerFixturePath,
      ["/S", `/D=${missingManifestDir}`],
      { encoding: "utf-8", stdio: ["ignore", "pipe", "pipe"] },
    );
    if (missingManifestResult.status !== 2) {
      throw new Error(
        `missing-manifest uninstall exited with ${String(missingManifestResult.status)}`,
      );
    }
    if (!existsSync(join(missingManifestDir, "TCode.exe"))) {
      throw new Error("missing-manifest uninstall deleted the application payload");
    }

    // 卸载器文件被占用时普通卸载必须失败退出并恢复清单，解除占用后可以再次卸载完成清理。
    const lockedUninstallerDir = join(tempRoot, "locked-uninstaller-uninstall");
    const lockedManifest = "TCode.exe\r\nlaunch-link.txt\r\n.tcode-install-manifest\r\n";
    mkdirSync(lockedUninstallerDir, { recursive: true });
    writeFileSync(join(lockedUninstallerDir, "TCode.exe"), "payload");
    writeFileSync(join(lockedUninstallerDir, "launch-link.txt"), "link");
    writeFileSync(join(lockedUninstallerDir, "uninstaller.exe"), "uninstaller-placeholder");
    writeFileSync(join(lockedUninstallerDir, ".tcode-install-manifest"), lockedManifest, "utf8");
    const fileLock = await startFileLock(join(lockedUninstallerDir, "uninstaller.exe"));
    try {
      const lockedResult = spawnSync(uninstallerFixturePath, ["/S", `/D=${lockedUninstallerDir}`], {
        encoding: "utf-8",
        stdio: ["ignore", "pipe", "pipe"],
      });
      if (lockedResult.status !== 2) {
        throw new Error(`locked-uninstaller uninstall exited with ${String(lockedResult.status)}`);
      }
      if (!existsSync(join(lockedUninstallerDir, "uninstaller.exe"))) {
        throw new Error("locked-uninstaller uninstall deleted the uninstaller file");
      }
      if (
        !existsSync(join(lockedUninstallerDir, ".tcode-install-manifest")) ||
        readFileSync(join(lockedUninstallerDir, ".tcode-install-manifest"), "utf8") !==
          lockedManifest
      ) {
        throw new Error("locked-uninstaller uninstall did not restore the install manifest");
      }
    } finally {
      await fileLock.release();
    }
    const lockedRetryResult = spawnSync(
      uninstallerFixturePath,
      ["/S", `/D=${lockedUninstallerDir}`],
      { encoding: "utf-8", stdio: ["ignore", "pipe", "pipe"] },
    );
    if (lockedRetryResult.status !== 0) {
      throw new Error(
        `uninstaller retry after lock release exited with ${String(lockedRetryResult.status)}`,
      );
    }
    if (existsSync(lockedUninstallerDir)) {
      throw new Error("uninstaller retry left the installation directory behind");
    }

    for (const scenario of ["preserved", "stale", "deleted"]) {
      const installerPath = join(tempRoot, `${scenario}-fixture.exe`);
      const installDir = join(tempRoot, `${scenario}-install`);
      compileFixture({
        makensisPath,
        nsisDir,
        nsisResourcesDir,
        outputPath: installerPath,
        shortcutState: scenario,
        defaultLogPath: join(tempRoot, `${scenario}-default.log`),
        elevatedLogPath: join(tempRoot, `${scenario}-elevated.log`),
      });
      const customLogPath = scenario === "stale" ? join(tempRoot, "custom.log") : undefined;
      runFixture(installerPath, installDir, customLogPath);
      assertInstallerLog(customLogPath ?? join(tempRoot, `${scenario}-default.log`), "silent");

      const appExe = join(installDir, "TCode.exe");
      const startMenuLink = join(installDir, "start-menu.lnk");
      const desktopLink = join(installDir, "desktop.lnk");
      const launchLink = readFileSync(join(installDir, "launch-link.txt"), "utf-8");
      if (normalizeWindowsPath(launchLink) !== normalizeWindowsPath(appExe)) {
        throw new Error(`${scenario}: launchLink did not resolve to appExe`);
      }

      if (scenario !== "deleted") {
        const readShortcutTargetResult = readFileSync(
          join(installDir, "read-shortcut-target.txt"),
          "utf-8",
        );
        const expectedInitialTarget =
          scenario === "preserved" ? appExe : join(installDir, "stale-target.exe");
        if (
          normalizeWindowsPath(readShortcutTargetResult) !==
          normalizeWindowsPath(expectedInitialTarget)
        ) {
          throw new Error(
            `${scenario}: installer could not read shortcut target: ${readShortcutTargetResult}`,
          );
        }

        for (const shortcutPath of [startMenuLink, desktopLink]) {
          if (!existsSync(shortcutPath)) {
            throw new Error(`${scenario}: expected shortcut was not recreated: ${shortcutPath}`);
          }
          const target = readShortcutProperty(shortcutPath, "targetPath");
          if (normalizeWindowsPath(target) !== normalizeWindowsPath(appExe)) {
            throw new Error(`${scenario}: shortcut target mismatch: ${target}`);
          }
          const shortcutArguments = readShortcutProperty(shortcutPath, "arguments");
          const expectedArguments = scenario === "preserved" ? "--preserved" : "";
          if (shortcutArguments !== expectedArguments) {
            throw new Error(`${scenario}: shortcut arguments mismatch: ${shortcutArguments}`);
          }
        }
      } else if (existsSync(startMenuLink) || existsSync(desktopLink)) {
        throw new Error(`${scenario}: a user-deleted shortcut was recreated`);
      }
    }

    const elevatedInstallerPath = join(tempRoot, "elevated-fixture.exe");
    const elevatedInstallDir = join(tempRoot, "elevated-install");
    const elevatedLogPath = join(tempRoot, "elevated.log");
    const attackerLogPath = join(tempRoot, "attacker.log");
    writeFileSync(attackerLogPath, "canary", "utf8");
    compileFixture({
      makensisPath,
      nsisDir,
      nsisResourcesDir,
      outputPath: elevatedInstallerPath,
      shortcutState: "deleted",
      defaultLogPath: join(tempRoot, "elevated-default.log"),
      elevatedLogPath,
      forceElevatedInner: true,
    });
    runFixture(elevatedInstallerPath, elevatedInstallDir, attackerLogPath);
    if (readFileSync(attackerLogPath, "utf8") !== "canary") {
      throw new Error("elevated installer modified caller-controlled /LOG path");
    }
    assertInstallerLog(elevatedLogPath, "silent", "elevated-inner");
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }

  process.stdout.write("[installer-nsh-smoke] passed\n");
}

await main();
