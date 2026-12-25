import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { PlatformChannels } from "@tcode/shared";
import { TCodeIntlProvider } from "../src/i18n/IntlProvider.js";
import { DataBaseDirControl } from "../src/settings/DataBaseDirControl.js";

test("迁移失败显示对应原因，保留候选目录，允许取消选择、重选并保存", async (t) => {
  const dom = new JSDOM("<div id='root'></div>", { url: "http://localhost/" });
  const globals = {
    window: dom.window,
    document: dom.window.document,
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  const original = Object.getOwnPropertyDescriptors(globalThis);
  Object.assign(globalThis, globals);
  const root = createRoot(document.getElementById("root")!);
  t.after(async () => {
    await act(async () => root.unmount());
    dom.window.close();
    for (const key of Object.keys(globals)) {
      if (original[key]) Object.defineProperty(globalThis, key, original[key]);
      else Reflect.deleteProperty(globalThis, key);
    }
  });

  let selected: string | null = "C:/first";
  const saves: string[] = [];
  let code: string | undefined;
  function Settings() {
    const [dir, setDir] = React.useState("C:/before");
    return (
      <DataBaseDirControl
        dataBaseDir={dir}
        defaultHomeDir="C:/home"
        onSelectDataBaseDir={async () => selected}
        onDataBaseDirChange={async (candidate) => {
          saves.push(candidate);
          // Electron 的 invoke 拒绝会把主进程错误包装为带通道名的消息。
          if (code)
            throw new Error(
              `Error invoking remote method '${PlatformChannels.UpdateDataBaseDir}': Error: ${code}`,
            );
          setDir(candidate);
        }}
      />
    );
  }
  await act(async () => {
    root.render(
      <TCodeIntlProvider initialLocale="zh-CN">
        <Settings />
      </TCodeIntlProvider>,
    );
  });
  const input = document.querySelector<HTMLInputElement>(
    '[data-testid="settings-data-base-dir-input"]',
  )!;
  const browse = document.querySelector<HTMLButtonElement>(
    '[data-testid="settings-data-base-dir-browse"]',
  )!;
  const save = document.querySelector<HTMLButtonElement>(
    '[data-testid="settings-data-base-dir-save"]',
  )!;
  const status = () =>
    document.querySelector('[data-testid="settings-data-base-dir-status"]')?.textContent;

  await act(async () => browse.click());
  assert.equal(input.value, "C:/first");
  assert.deepEqual(saves, []);
  for (const [error, message] of [
    ["DATA_BASE_DIR_MIGRATION_CORRUPT", "数据库完整性检查失败。路径未更改，原有文件已保留。"],
    [
      "DATA_BASE_DIR_MIGRATION_SYMLINK",
      "源数据目录含有符号链接，路径未更改。请将要迁移的链接替换为实际文件或文件夹后重试。",
    ],
    [
      "DATA_BASE_DIR_MIGRATION_UNVERIFIED",
      "无法确认迁移数据完整，路径未更改。请保留原有文件，检查后重试或选择其他目录。",
    ],
    [
      "DATA_BASE_DIR_FORBIDDEN_WINDOWS_INSTALL_DIR",
      "不能选择 TCode 安装目录作为数据存储路径。请选择安装目录之外的文件夹。",
    ],
    ["Data directory migration failed", "数据复制失败，路径未更改。"],
  ] as const) {
    code = error;
    await act(async () => save.click());
    assert.equal(status(), message);
    assert.equal(input.value, "C:/first");
    assert.equal(save.disabled, false);
  }
  selected = null;
  await act(async () => browse.click());
  assert.equal(input.value, "C:/first");
  assert.equal(status(), "数据复制失败，路径未更改。");
  selected = "C:/second";
  await act(async () => browse.click());
  assert.equal(input.value, "C:/second");
  assert.equal(status(), undefined);
  code = undefined;
  await act(async () => save.click());
  assert.deepEqual(saves, [...Array(5).fill("C:/first"), "C:/second"]);
  assert.equal(status(), "数据已保存，重启应用后生效。");
  assert.equal(save.disabled, true);
});
