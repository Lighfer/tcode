import { isAbsoluteFilePath, joinFilePath, toFileUrl } from "@/lib/path.js";

/** 只描述用户可执行的入口；解析本身不创建 guest 或读取文件。 */
export function resolveHtmlFilePreview(options: {
  type: string;
  path?: string;
  language?: string;
  workspacePath?: string;
  supportsBrowser: boolean;
  isRemote: boolean;
}): { url: string | null; reason: "desktop" | "remote" | "path" | null } | null {
  const isFile = options.type === "file" || options.type === "text";
  if (!isFile || !(/\.html?$/iu.test(options.path ?? "") || options.language === "html")) {
    return null;
  }
  if (!options.supportsBrowser) return { url: null, reason: "desktop" };
  // 远端的同名绝对路径不能交给桌面 file://，即使它恰好存在。
  if (options.isRemote) return { url: null, reason: "remote" };
  const path = options.path ? joinFilePath(options.workspacePath ?? "", options.path) : "";
  if (!isAbsoluteFilePath(path)) return { url: null, reason: "path" };
  return { url: toFileUrl(path), reason: null };
}
