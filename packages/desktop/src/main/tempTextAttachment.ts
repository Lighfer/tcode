import { lstat, mkdir, realpath, unlink, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { isAbsolute, join, relative, sep } from "node:path";
import { getDataBaseDir } from "@tcode/services/node";
import type {
  CreateTempTextAttachmentRequest,
  CreateTempTextAttachmentResult,
  RemoveTempTextAttachmentRequest,
} from "@tcode/shared";

const TEMP_TEXT_ATTACHMENT_DIR = "paste-attachments";
const MIME_TYPE = "text/plain" as const;
const DATE_DIRECTORY_PATTERN = /^\d{4}-\d{2}-\d{2}$/u;
const TEMP_ATTACHMENT_FILENAME_PATTERN = /^.+-[0-9a-f]{8}\.txt$/u;

function isMissingPathError(error: unknown): boolean {
  return (error as NodeJS.ErrnoException | null)?.code === "ENOENT";
}

async function lstatIfExists(path: string) {
  try {
    return await lstat(path);
  } catch (error) {
    if (isMissingPathError(error)) return null;
    throw error;
  }
}

async function assertRealDirectory(path: string): Promise<void> {
  const info = await lstat(path);
  if (!info.isDirectory() || info.isSymbolicLink()) {
    throw new Error(`临时文本附件目录不是普通目录或为链接: ${path}`);
  }
}

async function resolveSafeTempDirectory(options: {
  create: boolean;
  dateDirectory?: string;
}): Promise<{ baseDir: string; tempRoot: string; targetDir: string }> {
  const baseDir = getDataBaseDir();
  if (options.create) {
    await mkdir(baseDir, { recursive: true, mode: 0o700 });
  }
  await assertRealDirectory(baseDir);

  let current = baseDir;
  const requiredDirectories = [".tcode", "tmp", TEMP_TEXT_ATTACHMENT_DIR];
  if (options.dateDirectory) requiredDirectories.push(options.dateDirectory);
  for (const directoryName of requiredDirectories) {
    current = join(current, directoryName);
    let info = await lstatIfExists(current);
    if (!info) {
      if (!options.create) {
        throw new Error(`临时文本附件目录不存在: ${current}`);
      }
      // 多个窗口首次粘贴可能同时发现目录不存在。仅接受并发创建，随后照常核实目录类型。
      try {
        await mkdir(current, { mode: 0o700 });
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      }
      info = await lstat(current);
    }
    if (!info.isDirectory() || info.isSymbolicLink()) {
      throw new Error(`临时文本附件目录不是普通目录或为链接: ${current}`);
    }
  }

  const tempRoot = join(baseDir, ".tcode", "tmp", TEMP_TEXT_ATTACHMENT_DIR);
  const canonicalBaseDir = await realpath(baseDir);
  const canonicalTempRoot = await realpath(tempRoot);
  const relativeRoot = relative(canonicalBaseDir, canonicalTempRoot);
  if (
    relativeRoot.length === 0 ||
    relativeRoot === ".." ||
    relativeRoot.startsWith(`..${sep}`) ||
    isAbsolute(relativeRoot)
  ) {
    throw new Error("临时文本附件目录落在统一数据根之外");
  }
  return { baseDir, tempRoot, targetDir: current };
}

/** 在当天的专用目录中独占创建 UTF-8 文本文件，返回可交给会话的路径引用。 */
export async function createTempTextAttachment(
  payload: CreateTempTextAttachmentRequest,
): Promise<CreateTempTextAttachmentResult> {
  if (typeof payload.text !== "string" || payload.text.length === 0) {
    throw new Error("Temporary text attachment content is empty");
  }

  const now = new Date();
  const dateDir = [now.getFullYear(), pad(now.getMonth() + 1), pad(now.getDate())].join("-");
  const { targetDir: rootDir } = await resolveSafeTempDirectory({
    create: true,
    dateDirectory: dateDir,
  });

  const filename = buildTempTextAttachmentFilename(payload.filename);
  const localPath = join(rootDir, filename);
  const content = Buffer.from(payload.text, "utf8");
  await writeFile(localPath, content, { flag: "wx", mode: 0o600 });

  return {
    filename,
    localPath,
    mimeType: MIME_TYPE,
    sizeBytes: content.byteLength,
  };
}

/**
 * 删除输入框未采用的临时文本附件。只允许删除统一数据根 tmp/paste-attachments
 * 下已存在的普通文件，拒绝链接与目录外路径；删除失败返回 false 由调用方忽略。
 */
export async function removeTempTextAttachment(
  payload: RemoveTempTextAttachmentRequest,
): Promise<boolean> {
  const localPath = payload?.localPath;
  if (typeof localPath !== "string" || localPath.length === 0 || !isAbsolute(localPath)) {
    return false;
  }
  try {
    const { tempRoot } = await resolveSafeTempDirectory({ create: false });
    const info = await lstat(localPath).catch(() => null);
    if (!info?.isFile() || info.isSymbolicLink()) return false;
    const canonicalRoot = await realpath(tempRoot);
    const canonicalTarget = await realpath(localPath);
    const relativePath = relative(canonicalRoot, canonicalTarget);
    if (
      relativePath.length === 0 ||
      relativePath === ".." ||
      relativePath.startsWith(`..${sep}`) ||
      isAbsolute(relativePath)
    ) {
      return false;
    }
    const pathSegments = relativePath.split(/[\\/]/u).filter(Boolean);
    if (
      pathSegments.length !== 2 ||
      !DATE_DIRECTORY_PATTERN.test(pathSegments[0] ?? "") ||
      !TEMP_ATTACHMENT_FILENAME_PATTERN.test(pathSegments[1] ?? "")
    ) {
      return false;
    }
    try {
      await unlink(canonicalTarget);
      return true;
    } catch {
      return false;
    }
  } catch {
    return false;
  }
}

function buildTempTextAttachmentFilename(filename: string | undefined): string {
  const rawBase = filename?.trim() || "pasted-text.txt";
  const normalized = rawBase.replaceAll("\0", "-").replace(/[\\/:]/gu, "-");
  const safeName = normalized.endsWith(".txt") ? normalized : `${normalized}.txt`;
  const suffix = randomUUID().slice(0, 8);
  const dotIndex = safeName.lastIndexOf(".");
  if (dotIndex <= 0) {
    return `${safeName}-${suffix}.txt`;
  }
  return `${safeName.slice(0, dotIndex)}-${suffix}${safeName.slice(dotIndex)}`;
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}
