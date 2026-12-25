import { execFile } from "node:child_process";
import { realpath, stat } from "node:fs/promises";
import { normalize } from "node:path";
import { fileURLToPath } from "node:url";
import type { BrowserWindow, Shell } from "electron";
import { isExecutableFilePath, type ConfirmExecutableFileOpen } from "./file-open-apps/index.js";

let cachedElectronShell: Shell | null = null;

async function getElectronShell(): Promise<Shell> {
  if (!cachedElectronShell) {
    const electronModule = await import("electron");
    cachedElectronShell = electronModule.shell;
  }
  return cachedElectronShell;
}

type DesktopIpcLogger = {
  info?: (...args: unknown[]) => void;
  warn: (...args: unknown[]) => void;
};

export interface DesktopLocalOpenDeps {
  openPath?: (target: string) => Promise<string>;
  showItemInFolder?: (target: string) => void;
  resolveRealpath?: (target: string) => Promise<string>;
  isFilePath?: (target: string) => Promise<boolean>;
  confirmExecutableOpen?: ConfirmExecutableFileOpen;
  platform?: NodeJS.Platform;
}

/**
 * 将本地打开输入（普通路径或含中文/空格的 `file://` URI）规范化为文件系统路径。
 * 对未预先百分号编码的非 ASCII 字符通过 `new URL` 统一编码后交由 `fileURLToPath` 解码。
 */
export function decodeLocalOpenPath(rawPath: string): { path?: string; error?: string } {
  const trimmed = typeof rawPath === "string" ? rawPath.trim() : "";
  if (!trimmed) {
    return { error: "empty path" };
  }
  if (/^file:\/\//i.test(trimmed)) {
    try {
      const normalizedUrl = new URL(trimmed);
      return { path: normalize(fileURLToPath(normalizedUrl)) };
    } catch (error) {
      return { error: error instanceof Error ? error.message : String(error) };
    }
  }
  return { path: normalize(trimmed) };
}

export async function openFileUrlInDefaultApp(
  url: string,
  logger: DesktopIpcLogger,
  deps: DesktopLocalOpenDeps = {},
): Promise<{ success: boolean; error?: string; cancelled?: boolean }> {
  const decoded = decodeLocalOpenPath(url);
  if (!decoded.path) {
    const error = decoded.error ?? "invalid file URL";
    logger.warn("[open-external] file URL 打开失败", { url, error });
    return { success: false, error };
  }
  return openPathInDefaultApp(decoded.path, logger, deps);
}

export async function openPathInDefaultApp(
  rawPath: string,
  logger: DesktopIpcLogger,
  deps: DesktopLocalOpenDeps = {},
): Promise<{ success: boolean; error?: string; cancelled?: boolean }> {
  const decoded = decodeLocalOpenPath(rawPath);
  if (!decoded.path) {
    const error = decoded.error ?? "empty path";
    logger.warn("[open-external] 本地文件打开失败", { path: rawPath, error });
    return { success: false, error };
  }

  let target = decoded.path;
  try {
    target = await (deps.resolveRealpath ?? realpath)(decoded.path);
  } catch {
    // 路径不存在或无法解析时仍尝试用规范化后的原路径，让系统返回更具体的错误。
  }

  // 系统默认打开会直接执行 .terminal/.command/.bat 等文件；先让用户确认。取消不是失败。
  if (
    deps.confirmExecutableOpen &&
    (await isExecutableFilePath(target)) &&
    !(await deps.confirmExecutableOpen(target))
  ) {
    logger.info?.("[open-external] 用户取消打开可执行类文件", { path: target });
    return { success: true, cancelled: true };
  }

  try {
    const targetOpenPath =
      deps.openPath ??
      (async (targetPath: string) => (await getElectronShell()).openPath(targetPath));
    const error = await targetOpenPath(target);
    if (error) {
      logger.warn("[open-external] 本地文件打开失败", { path: target, error });
      return { success: false, error };
    }
    logger.info?.("[open-external] 本地文件打开成功", { path: target });
    return { success: true };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logger.warn("[open-external] 本地文件打开失败", { path: target, error: message });
    return { success: false, error: message };
  }
}

export async function openPathInFileManager(
  rawPath: string,
  logger: DesktopIpcLogger,
  deps: DesktopLocalOpenDeps = {},
): Promise<{ success: boolean; error?: string }> {
  const decoded = decodeLocalOpenPath(rawPath);
  if (!decoded.path) {
    return { success: false, error: decoded.error ?? "empty path" };
  }
  let target = decoded.path;
  try {
    target = await (deps.resolveRealpath ?? realpath)(decoded.path);
  } catch {
    // 路径不存在或无法解析时仍尝试用规范化后的原路径打开，便于定位权限等问题。
  }

  const checkIsFile =
    deps.isFilePath ??
    (async (candidate: string) => {
      try {
        return (await stat(candidate)).isFile();
      } catch {
        return false;
      }
    });
  if (await checkIsFile(target)) {
    const showItemInFolder =
      deps.showItemInFolder ??
      (await getElectronShell()).showItemInFolder.bind(await getElectronShell());
    showItemInFolder(target);
    return { success: true };
  }

  if ((deps.platform ?? process.platform) === "darwin" && !deps.openPath) {
    return openDarwinPathInFileManager(target, logger);
  }

  const targetOpenPath =
    deps.openPath ??
    (async (targetPath: string) => (await getElectronShell()).openPath(targetPath));
  const error = await targetOpenPath(target);
  if (error) {
    logger.warn("[open-in-file-manager] shell.openPath 失败", {
      path: target,
      error,
    });
    return { success: false, error };
  }
  return { success: true };
}

export { openPathInFileManager as revealFileInFileManager };

export async function captureWindowScreenshot(senderWindow: BrowserWindow | null) {
  if (!senderWindow || senderWindow.isDestroyed()) {
    return null;
  }

  // 报错横幅里的反馈需要带上用户看到的现场。
  // 这里在 main 进程截当前窗口，避免 renderer 走屏幕录制权限或只能截到局部 DOM。
  const image = await senderWindow.webContents.capturePage();
  const buffer = image.toPNG();
  return {
    dataBase64: buffer.toString("base64"),
    filename: `tcode-error-${new Date().toISOString().replace(/[:.]/g, "-")}.png`,
    contentType: "image/png",
    size: buffer.byteLength,
  };
}

async function openDarwinPathInFileManager(target: string, logger: DesktopIpcLogger) {
  const runOpen = (args: string[]) =>
    new Promise<void>((resolve, reject) => {
      execFile("open", args, (error) => (error ? reject(error) : resolve()));
    });

  try {
    await runOpen([target]);
    return { success: true };
  } catch (firstError) {
    try {
      await runOpen(["-a", "Finder", target]);
      return { success: true };
    } catch (finderError) {
      const shellMessage = await (await getElectronShell()).openPath(target);
      if (!shellMessage) {
        return { success: true };
      }
      logger.warn("[open-in-file-manager] macOS 打开目录均失败", {
        path: target,
        shellMessage,
        firstError: firstError instanceof Error ? firstError.message : String(firstError),
        finderError: finderError instanceof Error ? finderError.message : String(finderError),
      });
      return { success: false, error: shellMessage };
    }
  }
}
