#!/usr/bin/env node

import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { basename, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { isPrereleaseVersion, toChannelManifestName } from "./update-feed.mjs";

const clientReleaseNotes = JSON.parse(
  readFileSync(new URL("../src/main/clientReleaseNotes.json", import.meta.url), "utf8"),
);

const UPDATE_MANIFEST_NAMES = new Set([
  "latest.yml",
  "latest-mac.yml",
  "latest-linux.yml",
  "latest-linux-arm64.yml",
]);

function unquoteYamlScalar(value) {
  const trimmed = value.trim();
  if (
    (trimmed.startsWith("'") && trimmed.endsWith("'")) ||
    (trimmed.startsWith('"') && trimmed.endsWith('"'))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function parseYamlScalar(value) {
  const raw = unquoteYamlScalar(value);
  if (raw !== "" && /^-?\d+$/.test(raw)) {
    return Number(raw);
  }
  return raw;
}

export function parseElectronUpdateManifest(text) {
  const result = {
    files: [],
  };
  let currentFile = null;

  for (const rawLine of text.split(/\r?\n/)) {
    if (rawLine.trim() === "" || rawLine.trim().startsWith("#")) {
      continue;
    }

    const fileItem = rawLine.match(/^\s+-\s+url:\s*(.+)$/);
    if (fileItem?.[1]) {
      currentFile = { url: String(parseYamlScalar(fileItem[1])) };
      result.files.push(currentFile);
      continue;
    }

    const fileField = rawLine.match(/^\s+(sha512|sha2|size|blockMapSize):\s*(.+)$/);
    if (fileField?.[1] && fileField[2] && currentFile) {
      currentFile[fileField[1]] = parseYamlScalar(fileField[2]);
      continue;
    }

    const top = rawLine.match(/^(version|path|sha512|releaseDate):\s*(.+)$/);
    if (top?.[1] && top[2]) {
      currentFile = null;
      result[top[1]] = parseYamlScalar(top[2]);
      continue;
    }
  }

  if (typeof result.version !== "string" || result.version.trim() === "") {
    throw new Error("invalid electron update manifest: missing version");
  }

  if (result.files.length === 0 && typeof result.path === "string") {
    result.files.push({
      url: result.path,
      ...(typeof result.sha512 === "string" ? { sha512: result.sha512 } : {}),
    });
  }

  return {
    ...result,
    version: result.version.trim(),
  };
}

export function stringifyElectronUpdateManifest(manifest) {
  const lines = [`version: ${manifest.version}`, "files:"];
  for (const file of manifest.files) {
    lines.push(`  - url: ${file.url}`);
    if (typeof file.sha512 === "string") {
      lines.push(`    sha512: ${file.sha512}`);
    }
    if (typeof file.sha2 === "string") {
      lines.push(`    sha2: ${file.sha2}`);
    }
    if (typeof file.size === "number") {
      lines.push(`    size: ${file.size}`);
    }
    // AppImage 的块映射内嵌在文件尾部，electron-updater 靠 blockMapSize 定位它做差分下载。
    if (typeof file.blockMapSize === "number") {
      lines.push(`    blockMapSize: ${file.blockMapSize}`);
    }
  }
  if (typeof manifest.path === "string") {
    lines.push(`path: ${manifest.path}`);
  }
  if (typeof manifest.sha512 === "string") {
    lines.push(`sha512: ${manifest.sha512}`);
  }
  if (typeof manifest.releaseDate === "string") {
    lines.push(`releaseDate: '${manifest.releaseDate}'`);
  }
  if (typeof manifest.releaseNotes === "string" && manifest.releaseNotes !== "") {
    // JSON 字符串是合法的 YAML 双引号标量，可安全承载多行 Markdown 与引号。
    lines.push(`releaseNotes: ${JSON.stringify(manifest.releaseNotes)}`);
  }
  return `${lines.join("\n")}\n`;
}

function listFilesRecursive(rootDir) {
  const files = [];
  const queue = [rootDir];
  while (queue.length > 0) {
    const current = queue.pop();
    if (!current) {
      continue;
    }
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const fullPath = join(current, entry.name);
      if (entry.isDirectory()) {
        queue.push(fullPath);
        continue;
      }
      if (entry.isFile()) {
        files.push(fullPath);
      }
    }
  }
  return files;
}

function readUpdateManifest(filePath) {
  try {
    return parseElectronUpdateManifest(readFileSync(filePath, "utf8"));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`invalid electron update manifest: ${filePath}: ${message}`);
  }
}

function pickPrimaryUpdatePath(files, currentPath) {
  const urls = files.map((file) => file.url);
  return (
    urls.find((url) => url.endsWith(".zip")) ??
    urls.find((url) => url.endsWith(".exe")) ??
    urls.find((url) => url.endsWith(".AppImage")) ??
    currentPath ??
    urls[0]
  );
}

export function mergeElectronUpdateManifests(manifests) {
  if (manifests.length === 0) {
    throw new Error("no electron update manifests to merge");
  }

  const version = manifests[0]?.version;
  if (!version) {
    throw new Error("no electron update manifests to merge");
  }
  const filesByUrl = new Map();
  let releaseDate = manifests[0].releaseDate;

  for (const manifest of manifests) {
    if (manifest.version !== version) {
      throw new Error(`cannot merge update manifests ${manifest.version} and ${version}`);
    }
    if (typeof manifest.releaseDate === "string" && manifest.releaseDate > (releaseDate ?? "")) {
      releaseDate = manifest.releaseDate;
    }
    for (const file of manifest.files) {
      filesByUrl.set(file.url, file);
    }
  }

  const files = [...filesByUrl.values()];
  if (files.length === 0) {
    throw new Error(`merged update manifest ${version} has no files`);
  }

  const path = pickPrimaryUpdatePath(files, manifests[0].path);
  const primary = files.find((file) => file.url === path);

  return {
    version,
    files,
    path,
    ...(typeof primary?.sha512 === "string" ? { sha512: primary.sha512 } : {}),
    ...(typeof releaseDate === "string" ? { releaseDate } : {}),
  };
}

/**
 * 汇总各平台的构建输出，生成可直接放到更新服务器根目录的发布目录。
 *
 * 只发布 manifest 引用的安装包及其 .blockmap，win-unpacked、.app 等打包中间目录里的
 * 同扩展名文件不会被误收。同名 manifest（如 mac 的 arm64 与 x64）合并为一份，
 * 通道由版本号决定：预览版只写 preview*.yml，正式版同时写 latest*.yml 与 preview*.yml，
 * preview 用户因此不会落后于正式版。
 */
export function collectReleaseAssets(sourceRoot, outputRoot, options = {}) {
  const explicitNotes = options.releaseNotes;
  const resolvedSource = resolve(sourceRoot);
  const resolvedOutput = resolve(outputRoot);

  const manifestsByName = new Map();
  const filePathsByName = new Map();
  for (const filePath of listFilesRecursive(resolvedSource)) {
    const name = basename(filePath);
    if (UPDATE_MANIFEST_NAMES.has(name)) {
      const bucket = manifestsByName.get(name) ?? [];
      bucket.push(readUpdateManifest(filePath));
      manifestsByName.set(name, bucket);
    } else if (!filePathsByName.has(name)) {
      filePathsByName.set(name, filePath);
    }
  }

  if (manifestsByName.size === 0) {
    throw new Error(`no update manifests found under ${resolvedSource}`);
  }

  const mergedByName = new Map(
    [...manifestsByName].map(([name, manifests]) => [
      name,
      mergeElectronUpdateManifests(manifests),
    ]),
  );
  const versions = new Set([...mergedByName.values()].map((manifest) => manifest.version));
  if (versions.size > 1) {
    throw new Error(`release assets contain multiple versions: ${[...versions].join(", ")}`);
  }

  // 先确认引用的文件全部存在再写输出，避免留下引用了缺失文件的半成品发布目录。
  const assetPathsByName = new Map();
  for (const manifest of mergedByName.values()) {
    for (const { url } of manifest.files) {
      const installerPath = filePathsByName.get(url);
      if (!installerPath) {
        throw new Error(`update manifest references missing file ${url}`);
      }
      assetPathsByName.set(url, installerPath);
      const blockmapPath = filePathsByName.get(`${url}.blockmap`);
      if (blockmapPath) {
        assetPathsByName.set(`${url}.blockmap`, blockmapPath);
      }
    }
  }

  mkdirSync(resolvedOutput, { recursive: true });
  for (const [name, assetPath] of assetPathsByName) {
    copyFileSync(assetPath, join(resolvedOutput, name));
  }

  const mergedNames = [];
  for (const [name, manifest] of mergedByName) {
    const releaseNotes =
      explicitNotes ??
      (manifest.version === clientReleaseNotes.version ? clientReleaseNotes.markdown : "");
    const content = stringifyElectronUpdateManifest({
      ...manifest,
      ...(releaseNotes ? { releaseNotes } : {}),
    });
    const releaseChannels = isPrereleaseVersion(manifest.version)
      ? ["preview"]
      : ["stable", "preview"];
    for (const releaseChannel of releaseChannels) {
      const channelName = toChannelManifestName(name, releaseChannel);
      writeFileSync(join(resolvedOutput, channelName), content);
      mergedNames.push(channelName);
    }
  }

  return {
    copied: [...assetPathsByName.keys()],
    merged: mergedNames,
  };
}

function readFlag(argv, name) {
  const index = argv.indexOf(name);
  return index === -1 ? undefined : argv[index + 1];
}

function readReleaseNotes(notesFile) {
  if (!notesFile) {
    return "";
  }
  if (!existsSync(notesFile)) {
    console.warn(`[release-assets] 未找到更新说明 ${notesFile}，本次发布不带更新说明`);
    return "";
  }
  return readFileSync(notesFile, "utf8").replace(/\r\n/g, "\n").trim();
}

const entryHref = process.argv[1] ? pathToFileURL(process.argv[1]).href : null;
if (entryHref === import.meta.url) {
  try {
    const argv = process.argv.slice(2);
    const [sourceRoot, outputRoot] = argv;
    if (!sourceRoot || !outputRoot) {
      throw new Error(
        "usage: collect-release-assets.mjs <artifact-root> <output-dir> [--notes-file <path>]",
      );
    }

    const result = collectReleaseAssets(
      sourceRoot,
      outputRoot,
      readFlag(argv, "--notes-file")
        ? { releaseNotes: readReleaseNotes(readFlag(argv, "--notes-file")) }
        : {},
    );

    console.log(
      `[release-assets] copied=${result.copied.length} merged=${result.merged.join(",")}`,
    );
  } catch (error) {
    console.error(`[release-assets] ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
}
