import type { StaticFileEntry } from "../api/types.js";
import { isUpdateMetadataPath } from "./updatePath.js";
export type UpdateFileKind = "installer" | "blockmap" | "metadata" | "other";
export const UPDATE_FILE_KIND_LABELS: Readonly<Record<UpdateFileKind, string>> = {
  installer: "安装包",
  blockmap: "差分文件",
  metadata: "版本索引",
  other: "其他文件",
};
export function updateFileKind(path: string): UpdateFileKind {
  if (isUpdateMetadataPath(path)) return "metadata";
  if (/\.blockmap$/i.test(path)) return "blockmap";
  if (/\.(exe|dmg|pkg|appimage|deb|rpm|msi)$/i.test(path)) return "installer";
  return "other";
}
export function updateDirectoryChoices(files: readonly Pick<StaticFileEntry, "path">[]): string[] {
  return [
    "",
    ...new Set(
      files
        .filter((file) => file.path.includes("/"))
        .map((file) => file.path.slice(0, file.path.lastIndexOf("/"))),
    ),
  ].sort();
}
export function updateUploadPath(directory: string, fileName: string): string {
  return directory ? directory + "/" + fileName : fileName;
}
