// 内网更新服务器：静态 HTTP 服务的根目录直接存放 latest*.yml / preview*.yml、安装包与 blockmap。
export const TCODE_RELEASES_URL = "http://192.168.9.164:51234/";

// generic provider 只能靠 manifest 文件名区分通道：stable 读 latest*.yml，preview 读 preview*.yml。
// 发布 stable 时 preview*.yml 同步写入同一份内容，preview 用户因此不会落后于正式版。
export const UPDATE_CHANNEL_BY_RELEASE_CHANNEL = Object.freeze({
  stable: "latest",
  preview: "preview",
});

const ELECTRON_UPDATE_MANIFEST_BY_OS = Object.freeze({
  mac: "latest-mac.yml",
  win: "latest.yml",
  linux: "latest-linux.yml",
});

export function resolveElectronUpdateManifestName(os, arch) {
  if (os === "linux" && arch && arch !== "x64") {
    // electron-builder / electron-updater 只给非 x64 的 Linux 加 arch 后缀。
    // arm64 客户端读 latest-linux-arm64.yml，不能用 latest-linux.yml 冒充。
    const suffix = arch === "armv7l" ? "arm" : arch;
    return `latest-linux-${suffix}.yml`;
  }

  return ELECTRON_UPDATE_MANIFEST_BY_OS[os];
}

export function toChannelManifestName(manifestName, releaseChannel) {
  return manifestName.replace(/^latest/, UPDATE_CHANNEL_BY_RELEASE_CHANNEL[releaseChannel]);
}

// 版本号含连字符（如 0.0.2-preview.1）即预览版，与 semver 的 prerelease 约定一致。
export function isPrereleaseVersion(version) {
  return version.includes("-");
}

export function resolveDesktopUpdateFeed(options) {
  const overrideUrl = options.overrideUrl?.trim();
  return {
    provider: "generic",
    url: overrideUrl && options.isPackaged !== true ? overrideUrl : TCODE_RELEASES_URL,
  };
}

export function buildElectronBuilderPublish() {
  return {
    provider: "generic",
    url: TCODE_RELEASES_URL,
  };
}
