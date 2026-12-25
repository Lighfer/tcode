import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  ATTACHMENT_FILE_ASSOCIATION_GROUPS,
  buildAttachmentFileAssociations,
  buildWindowsAttachmentFileAssociationNsis,
  hasAttachmentFileAssociationExtension,
} from "./attachment-file-associations.mjs";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const installerNshPath = resolve(scriptDir, "../build/installer.nsh");
const builderConfigPath = resolve(scriptDir, "../electron-builder.config.js");

test("Windows 登记只写备选打开程序，不写扩展名默认值", () => {
  const script = buildWindowsAttachmentFileAssociationNsis("TCode");
  const extensions = ATTACHMENT_FILE_ASSOCIATION_GROUPS.flatMap((group) => group.extensions);
  for (const ext of extensions) {
    assert.match(
      script,
      new RegExp(`TCodeRegisterOneAttachment "${ext}" "TCode\\.${ext}\\.attachment"`),
    );
    assert.match(script, new RegExp(`TCodeUnregisterOneAttachment "${ext}"`));
  }
  assert.ok(script.includes("!macro TCodeRegisterAttachmentAssociations"));
  assert.ok(script.includes("!macro TCodeUnregisterAttachmentAssociations"));
  assert.doesNotMatch(script, /APP_ASSOCIATE|WriteRegStr .*Software\\Classes\\\./);

  const installerNsh = readFileSync(installerNshPath, "utf8");
  assert.ok(installerNsh.includes('"Software\\Classes\\.${EXT}\\OpenWithProgids"'));
  assert.doesNotMatch(
    installerNsh,
    /TCodeRegisterOneAttachment[\s\S]*WriteRegStr SHELL_CONTEXT "Software\\Classes\\\.\$\{EXT\}" ""/,
  );
  assert.ok(installerNsh.includes("tcode-file-associations.nsh"));
});

test("Windows 不使用 electron-builder 的 fileAssociations 自动登记", () => {
  const config = readFileSync(builderConfigPath, "utf8");
  assert.match(
    config,
    /targetPlatform\.os === "win32"[\s\S]*\? \[\]\s*:\s*buildAttachmentFileAssociations/,
  );
  assert.ok(config.includes("writeWindowsFileAssociationsInclude"));
  assert.ok(config.includes('to: "chrome-extension"'));
});

test("卸载清单校验失败时不会先执行系统入口清理", () => {
  const require = createRequire(import.meta.url);
  const builder = dirname(require.resolve("app-builder-lib/package.json"));
  const template = readFileSync(resolve(builder, "templates/nsis/uninstaller.nsh"), "utf8");
  const cleanup = template.indexOf("!insertmacro customRemoveFiles");
  const shortcuts = template.indexOf('Delete "$oldStartMenuLink"');
  const associations = template.indexOf("!insertmacro unregisterFileAssociations");
  assert.ok(cleanup >= 0 && shortcuts > cleanup && associations > cleanup);

  const installer = readFileSync(installerNshPath, "utf8");
  assert.doesNotMatch(installer, /^\s*!macro customUnInstall\s*$/mu);
  const hook = installer.match(/!macro unregisterFileAssociations([\s\S]*?)!macroend/u)?.[1];
  assert.ok(hook?.includes("!insertmacro TCodeUnregisterAttachmentAssociations"));
  assert.ok(hook.includes("TCode.OpenInTCode"));
});

test("Windows 卸载器清理协议键时同时识别带 -- 与旧版命令，其他程序注册保留", () => {
  const installerNsh = readFileSync(installerNshPath, "utf8");
  const protocolBlock = installerNsh.match(
    /!macro unregisterFileAssociations([\s\S]*?)!macroend/u,
  )?.[1];
  assert.ok(protocolBlock);
  assert.match(
    protocolBlock,
    /StrCmp \$R0 `"\$INSTDIR\\\$\{APP_EXECUTABLE_FILENAME\}" -- "%1"` tcodeProtocolDelete/u,
  );
  assert.match(
    protocolBlock,
    /StrCmp \$R0 `"\$INSTDIR\\\$\{APP_EXECUTABLE_FILENAME\}" "%1"` tcodeProtocolDelete/u,
  );
  assert.match(protocolBlock, /Goto tcodeProtocolCleanupDone/u);
  assert.match(
    protocolBlock,
    /tcodeProtocolDelete:\s*\r?\n\s*DeleteRegKey HKCU "Software\\Classes\\tcode"\s*\r?\n\s*tcodeProtocolCleanupDone:/u,
  );
});

test("附件扩展名匹配保持大小写无关且拒绝子串误判", () => {
  assert.equal(hasAttachmentFileAssociationExtension("C:\\docs\\a.PDF"), true);
  assert.equal(hasAttachmentFileAssociationExtension("C:\\docs\\a.ts"), false);
  assert.equal(hasAttachmentFileAssociationExtension("C:\\docs\\pdf"), false);
  const associations = buildAttachmentFileAssociations("TCode");
  const extensions = ATTACHMENT_FILE_ASSOCIATION_GROUPS.flatMap((group) => group.extensions);
  assert.equal(associations.length, extensions.length);
  assert.deepEqual(
    associations.map((association) => association.ext),
    extensions,
  );
  for (const association of associations) {
    assert.equal(typeof association.ext, "string");
    assert.match(association.mimeType, /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/i);
    assert.equal(association.role, "Viewer");
    assert.equal(association.rank, "Alternate");
  }
  assert.equal(
    associations.find((association) => association.ext === "pdf")?.mimeType,
    "application/pdf",
  );
  assert.equal(
    associations.find((association) => association.ext === "png")?.mimeType,
    "image/png",
  );
});
