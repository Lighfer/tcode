import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * 校验离屏录制窗口将要导航的目标 URL 是否仍指向本次创建的临时录制 HTML。
 * 录制会话与页面均用于捕获标签页画面，不允许在录制期间跳转到其它本地文件或网络地址。
 */
export function isAllowedRecorderNavigationUrl(
  targetUrl: string,
  expectedDocumentPath: string,
): boolean {
  let parsed: URL;
  try {
    parsed = new URL(targetUrl);
  } catch {
    return false;
  }

  if (parsed.protocol !== "file:") {
    return false;
  }

  if (parsed.search !== "" || parsed.hash !== "") {
    return false;
  }

  let actualPath: string;
  try {
    actualPath = resolve(fileURLToPath(parsed));
  } catch {
    return false;
  }

  const expectedPath = resolve(expectedDocumentPath);
  if (process.platform === "win32") {
    return actualPath.toLowerCase() === expectedPath.toLowerCase();
  }
  return actualPath === expectedPath;
}
