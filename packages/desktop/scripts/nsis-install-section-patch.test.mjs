import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import {
  PATCH_MARKER,
  patchNsisInstallSectionFile,
  patchNsisInstallSectionSource,
  patchNsisInstallUtilSource,
  restoreNsisInstallSectionFileSync,
} from "./patch-nsis-install-section.mjs";

function createInstallSectionFixture(eol = "\r\n") {
  return [
    "InitPluginsDir",
    "",
    "${IfNot} ${Silent}",
    "  SetDetailsPrint none",
    "${endif}",
    "",
    "!insertmacro uninstallOldVersion SHELL_CONTEXT",
    "!insertmacro handleUninstallResult SHELL_CONTEXT",
    "",
    '${if} $installMode == "all"',
    "  !insertmacro uninstallOldVersion HKEY_CURRENT_USER",
    "  !insertmacro handleUninstallResult HKEY_CURRENT_USER",
    "${endIf}",
    "",
    "SetOutPath $INSTDIR",
    "",
    "!insertmacro installApplicationFiles",
    "!insertmacro registryAddInstallInfo",
    "!insertmacro addStartMenuLink $keepShortcuts",
    "!insertmacro addDesktopLink $keepShortcuts",
  ].join(eol);
}

test("真实 electron-builder installSection.nsh 可幂等接入并恢复原字节", async () => {
  const require = createRequire(import.meta.url);
  const source = await readFile(
    join(
      dirname(require.resolve("app-builder-lib/package.json")),
      "templates/nsis/installSection.nsh",
    ),
    "utf8",
  );
  const root = await mkdtemp(join(tmpdir(), "tcode-nsis-template-"));
  const path = join(root, "installSection.nsh");
  try {
    await writeFile(path, source);
    const first = await patchNsisInstallSectionFile(path);
    assert.equal(first.changed, true);
    assert.equal(first.originalSource, source);
    const patched = await readFile(path, "utf8");
    const sequence = [
      "!insertmacro customInstallSectionStarted",
      "!insertmacro customInstallCleanupStarted",
      "!insertmacro uninstallOldVersion SHELL_CONTEXT",
      "!insertmacro uninstallOldVersion HKEY_CURRENT_USER",
      "!insertmacro customInstallCleanupCompleted",
      "!insertmacro customInstallExtractStarted",
      "!insertmacro installApplicationFiles",
      "!insertmacro customInstallExtractCompleted",
      "!insertmacro customInstallShortcutsStarted",
      "!insertmacro addStartMenuLink",
      "!insertmacro customInstallShortcutsCompleted",
    ].map((marker) => patched.indexOf(marker));
    assert.ok(
      sequence.every((index, offset) => index >= 0 && (!offset || index > sequence[offset - 1])),
    );
    assert.deepEqual(await patchNsisInstallSectionFile(path), {
      changed: false,
      originalSource: null,
    });
    restoreNsisInstallSectionFileSync({ filePath: path, originalSource: first.originalSource });
    assert.equal(await readFile(path, "utf8"), source);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("patchNsisInstallSectionSource 保持 CRLF 并在缺失锚点时失败", () => {
  const patched = patchNsisInstallSectionSource(createInstallSectionFixture());
  assert.ok(patched.includes(PATCH_MARKER.replaceAll("\n", "\r\n")));
  assert.ok(patched.includes("  SetDetailsPrint listonly\r\n"));
  assert.ok(patched.includes("!insertmacro customInstallExtractStarted\r\n"));
  assert.ok(patched.includes("!insertmacro customInstallExtractCompleted\r\n"));
  assert.ok(patched.includes("!insertmacro customInstallShortcutsStarted\r\n"));
  assert.ok(patched.includes("!insertmacro customInstallShortcutsCompleted\r\n"));
  assert.equal(patched.includes("SetDetailsPrint none"), false);
  assert.equal(patchNsisInstallSectionSource(patched), patched);
  assert.throws(() => patchNsisInstallSectionSource("InitPluginsDir\n"), /缺少预期锚点/);
});

test("installUtil.nsh 注入旧卸载前备份与失败提示宏且不回流旧名", async () => {
  const require = createRequire(import.meta.url);
  const source = await readFile(
    join(
      dirname(require.resolve("app-builder-lib/package.json")),
      "templates/nsis/include/installUtil.nsh",
    ),
    "utf8",
  );
  const patched = patchNsisInstallUtilSource(source);
  assert.ok(
    patched.indexOf("!insertmacro customOldUninstallPrepare") < patched.indexOf("UninstallLoop:"),
  );
  assert.ok(
    patched.includes(
      "!ifmacrodef customOldUninstallPrepare\n  !insertmacro customOldUninstallPrepare\n!endif",
    ),
  );
  assert.equal(patched.includes("TCodeStopPreviousInstallProcesses"), false);
  assert.ok(
    patched.indexOf("!insertmacro customOldUninstallRetryFailed") >
      patched.indexOf("UninstallLoop:"),
  );
  assert.ok(patched.includes("!else\n      MessageBox MB_RETRYCANCEL"));
  assert.equal(patchNsisInstallUtilSource(patched), patched);
  assert.ok(
    patchNsisInstallUtilSource(source.replaceAll("\n", "\r\n")).includes(
      "customOldUninstallPrepare\r\n",
    ),
  );
  assert.throws(() => patchNsisInstallUtilSource("unknown template"), /缺少预期锚点/);
});
