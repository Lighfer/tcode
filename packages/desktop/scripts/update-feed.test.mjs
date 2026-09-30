import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  buildElectronBuilderPublish,
  isPrereleaseVersion,
  resolveDesktopUpdateFeed,
  resolveElectronUpdateManifestName,
  TCODE_RELEASES_URL,
  toChannelManifestName,
  UPDATE_CHANNEL_BY_RELEASE_CHANNEL,
} from "./update-feed.mjs";

test("正式包默认走内网更新服务器的 generic feed", () => {
  assert.deepEqual(resolveDesktopUpdateFeed({ isPackaged: true }), {
    provider: "generic",
    url: "http://192.168.9.164:51234/",
  });
});

test("正式包忽略更新源覆盖", () => {
  assert.equal(
    resolveDesktopUpdateFeed({ isPackaged: true, overrideUrl: "http://127.0.0.1:8081" }).url,
    TCODE_RELEASES_URL,
  );
});

test("未打包开发构建可以覆盖 generic URL，空白覆盖值被忽略", () => {
  assert.deepEqual(
    resolveDesktopUpdateFeed({ isPackaged: false, overrideUrl: " http://127.0.0.1:8081 " }),
    {
      provider: "generic",
      url: "http://127.0.0.1:8081",
    },
  );
  assert.equal(
    resolveDesktopUpdateFeed({ isPackaged: false, overrideUrl: "   " }).url,
    TCODE_RELEASES_URL,
  );
});

test("electron-builder publish 与运行时 feed 指向同一发布目录", () => {
  assert.deepEqual(buildElectronBuilderPublish(), {
    provider: "generic",
    url: TCODE_RELEASES_URL,
  });
  assert.equal(
    buildElectronBuilderPublish().url,
    resolveDesktopUpdateFeed({ isPackaged: true }).url,
  );
});

test("开发态 dev-app-update.yml 与运行时 feed 指向同一发布目录", () => {
  const devConfig = readFileSync(new URL("../dev-app-update.yml", import.meta.url), "utf8");
  assert.match(devConfig, /^provider: generic$/m);
  assert.equal(devConfig.match(/^url: (\S+)$/m)?.[1], TCODE_RELEASES_URL);
});

test("含连字符的版本号视为预览版", () => {
  assert.equal(isPrereleaseVersion("0.0.2-preview.1"), true);
  assert.equal(isPrereleaseVersion("0.0.2"), false);
});

test("Linux 更新清单文件名跟 electron-updater 的 arch 后缀一致", () => {
  assert.equal(resolveElectronUpdateManifestName("linux", "x64"), "latest-linux.yml");
  assert.equal(resolveElectronUpdateManifestName("linux", "arm64"), "latest-linux-arm64.yml");
  assert.equal(resolveElectronUpdateManifestName("linux", "armv7l"), "latest-linux-arm.yml");
  assert.equal(resolveElectronUpdateManifestName("mac", "arm64"), "latest-mac.yml");
  assert.equal(resolveElectronUpdateManifestName("win", "arm64"), "latest.yml");
});

test("通道名与 electron-updater 的默认通道一致，preview manifest 沿用平台后缀", () => {
  assert.deepEqual(UPDATE_CHANNEL_BY_RELEASE_CHANNEL, { stable: "latest", preview: "preview" });
  assert.equal(toChannelManifestName("latest.yml", "stable"), "latest.yml");
  assert.equal(toChannelManifestName("latest.yml", "preview"), "preview.yml");
  assert.equal(toChannelManifestName("latest-mac.yml", "preview"), "preview-mac.yml");
  assert.equal(toChannelManifestName("latest-linux.yml", "preview"), "preview-linux.yml");
  assert.equal(
    toChannelManifestName("latest-linux-arm64.yml", "preview"),
    "preview-linux-arm64.yml",
  );
});
