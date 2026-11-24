import type { IFileService } from "@tcode/services";
import { browserPreviewSourceUrl, type FileWatchEvent } from "@tcode/shared";
import { getContainingDirectoryPath } from "@/lib/path.js";

const IGNORED_PATH_SEGMENT_RE = /[\\/](?:node_modules|\.git)(?:[\\/]|$)/;
const MAX_TRACKED_RESOURCES = 200;
const MAX_WATCHED_DIRECTORIES = 16;

export interface LiveReloadResources {
  paths: Map<string, string>;
  fingerprints: Map<string, string>;
}

/** file URL 或 preview URL 还原为本机磁盘路径。 */
export function fileUrlToLocalPath(url: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(browserPreviewSourceUrl(url));
  } catch {
    return null;
  }
  if (parsed.protocol !== "file:") return null;
  let pathname: string;
  try {
    pathname = decodeURIComponent(parsed.pathname);
  } catch {
    return null;
  }
  if (parsed.host) return `//${parsed.host}${pathname}`;
  return /^\/[a-zA-Z]:\//.test(pathname) ? pathname.slice(1) : pathname || null;
}

export function shouldLiveReloadForChange(changedPath: string | undefined): boolean {
  return !changedPath || !IGNORED_PATH_SEGMENT_RE.test(changedPath);
}

export function liveReloadPathKey(path: string): string {
  return path.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
}

export function collectLiveReloadResourcePaths(mainFilePath: string, urls: unknown): string[] {
  const result = new Map<string, string>([[liveReloadPathKey(mainFilePath), mainFilePath]]);
  if (Array.isArray(urls)) {
    for (const url of urls) {
      if (result.size >= MAX_TRACKED_RESOURCES) break;
      if (typeof url !== "string") continue;
      const path = fileUrlToLocalPath(url);
      if (path && shouldLiveReloadForChange(path)) result.set(liveReloadPathKey(path), path);
    }
  }
  return [...result.values()];
}

export function resolveLiveReloadWatchDirectories(paths: readonly string[]): string[] {
  const directories = new Map<string, string>();
  for (const path of paths) {
    if (directories.size >= MAX_WATCHED_DIRECTORIES) break;
    const directory = getContainingDirectoryPath(path);
    if (directory) directories.set(liveReloadPathKey(directory), directory);
  }
  return [...directories.values()];
}

function hashContent(content: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < content.length; index += 1) {
    hash ^= content.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16);
}

async function fingerprintPath(
  fileService: IFileService | undefined,
  path: string,
  withContent = false,
) {
  if (!fileService) return "unknown";
  try {
    const stat = await fileService.stat({ path });
    const meta = `${stat.mtimeMs ?? ""}:${stat.size ?? ""}`;
    if (!withContent) return meta;
    try {
      const { content } = await fileService.readDesignSourceFile({ path });
      return `${meta}:${hashContent(content)}`;
    } catch {
      return meta;
    }
  } catch {
    return "missing";
  }
}

export async function fingerprintLiveReloadResources(
  fileService: IFileService | undefined,
  paths: readonly string[],
): Promise<LiveReloadResources> {
  const fingerprints = await Promise.all(
    paths.map((path, index) => fingerprintPath(fileService, path, index === 0)),
  );
  return {
    paths: new Map(paths.map((path) => [liveReloadPathKey(path), path])),
    fingerprints: new Map(
      paths.map((path, index) => [liveReloadPathKey(path), fingerprints[index]!]),
    ),
  };
}

export async function isLiveReloadResourceChange(
  event: FileWatchEvent,
  resources: LiveReloadResources,
  fileService: IFileService | undefined,
): Promise<boolean> {
  if (event.changedPath) {
    return (
      shouldLiveReloadForChange(event.changedPath) &&
      resources.paths.has(liveReloadPathKey(event.changedPath))
    );
  }
  if (!fileService) return true;
  const directoryKey = liveReloadPathKey(event.dirPath);
  const candidates = [...resources.paths].filter(([, path]) => {
    const directory = getContainingDirectoryPath(path);
    return directory !== null && liveReloadPathKey(directory) === directoryKey;
  });
  const mainKey = [...resources.paths.keys()][0];
  const current = await Promise.all(
    candidates.map(([key, path]) => fingerprintPath(fileService, path, key === mainKey)),
  );
  return candidates.some(([key], index) => resources.fingerprints.get(key) !== current[index]);
}
