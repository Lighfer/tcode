/* eslint-disable max-lines -- 导出日志流程涉及文件收集、脱敏与打包，集中维护便于排查与一致性 */
import { constants } from "node:fs";
import {
  access,
  mkdir,
  mkdtemp,
  lstat,
  open,
  readdir,
  realpath,
  rm,
  rmdir,
  stat,
  type FileHandle,
} from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { dirname, isAbsolute, join, parse, posix, relative, resolve, sep } from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { ZipFile } from "yazl";

import {
  getAppConfigDir,
  getDataBaseDir,
  getExportLogDir as getDefaultExportLogDir,
  getExportLogStageDir as getDefaultExportLogStageDir,
  getTCodeDataRootDir,
} from "@tcode/services/node";
import { resolveBrokerSocketPath } from "@tcode/tcode-cua/broker";
import type { BrowserWindow } from "electron";
import {
  CLI_MEMORY_DIAGNOSTIC_DIRECTORY,
  CLI_MEMORY_FILE_PATTERN,
  sanitizeSensitiveLogChunk,
  scanPrivateKeyBlockOpenState,
  type Locale,
} from "@tcode/shared";
import { createAboutSnapshot, formatAboutDetail, readBuildMetadata } from "./about.js";
import { confirmExportLogs } from "./exportLogsConfirm.js";
import { logger } from "./logger.js";

function getTCodeDataDir() {
  return getAppConfigDir();
}

function getTCodeCliDir(tcodeDataRootDir: string) {
  return join(tcodeDataRootDir, "cli");
}

/**
 * Computer Use Helper 的运行目录。macOS 上 Helper 由 LaunchServices 启动，stderr 被系统丢弃，
 * 所以它把生命周期与后台输入诊断 tee 到 `<socket>.exit.log`（见 tcode-cua
 * helperExitLogPathFor）。同目录下还有 `.tokens` broker 凭据，收集时必须按文件名白名单。
 */
function getCuaHelperRunDir(tcodeDataRootDir: string) {
  return join(tcodeDataRootDir, "computer-use", "run");
}

function isCuaHelperDiagnosticFileName(fileName: string): boolean {
  return fileName.endsWith(".exit.log");
}

interface LogArchiveFileEntry {
  absolutePath: string;
  archivePath: string;
  /** 收集时所在固定根目录的真实路径，用于导出时再次确认父目录未被替换。 */
  rootDir?: string;
  /** 收集时文件身份；打开后必须与打开句柄一致，无 inode 文件系统降级比较大小与修改时间。 */
  identity?: LogArchiveFileIdentity;
}

interface LogArchiveFileIdentity {
  dev?: bigint;
  ino?: bigint;
  size?: bigint;
  mtimeNs?: bigint;
  birthtimeNs?: bigint;
}

let loggedNoInodeIdentityFallback = false;

function logNoInodeIdentityFallback(): void {
  if (loggedNoInodeIdentityFallback) return;
  loggedNoInodeIdentityFallback = true;
  logger.warn("[export-logs] 文件系统未提供 inode，导出时改用大小与修改时间复核文件身份");
}

function createLogArchiveFileIdentity(stats: {
  dev?: bigint;
  ino?: bigint;
  size?: bigint;
  mtimeNs?: bigint;
  birthtimeNs?: bigint;
}): LogArchiveFileIdentity {
  if (stats.ino === 0n || stats.ino === undefined) {
    logNoInodeIdentityFallback();
  }
  return {
    ...(stats.dev !== undefined ? { dev: stats.dev } : {}),
    ...(stats.ino !== undefined ? { ino: stats.ino } : {}),
    ...(stats.size !== undefined ? { size: stats.size } : {}),
    ...(stats.mtimeNs !== undefined ? { mtimeNs: stats.mtimeNs } : {}),
    ...(stats.birthtimeNs !== undefined ? { birthtimeNs: stats.birthtimeNs } : {}),
  };
}

/**
 * 判断文件身份是否一致。存在稳定 inode 时只认 dev/ino；inode 为 0 或缺失时
 * 只在双方都无稳定 inode 的情况下退化比较大小、修改时间和可用的创建时间。
 */
export function isSameLogArchiveFileIdentity(
  left: LogArchiveFileIdentity,
  right: LogArchiveFileIdentity,
): boolean {
  const leftIno = left.ino ?? 0n;
  const rightIno = right.ino ?? 0n;
  const leftHasStableInode = leftIno !== 0n;
  const rightHasStableInode = rightIno !== 0n;

  if (leftHasStableInode || rightHasStableInode) {
    return (
      leftHasStableInode &&
      rightHasStableInode &&
      leftIno === rightIno &&
      (left.dev === undefined || right.dev === undefined || left.dev === right.dev)
    );
  }

  if (
    left.size === undefined ||
    right.size === undefined ||
    left.mtimeNs === undefined ||
    right.mtimeNs === undefined
  ) {
    return false;
  }
  if (left.size !== right.size || left.mtimeNs !== right.mtimeNs) return false;
  if (left.dev !== undefined && right.dev !== undefined && left.dev !== right.dev) return false;
  if (
    left.birthtimeNs !== undefined &&
    right.birthtimeNs !== undefined &&
    left.birthtimeNs !== right.birthtimeNs
  ) {
    return false;
  }
  return true;
}

interface LogArchiveArtifacts {
  files: LogArchiveFileEntry[];
  aboutContent: string;
}

interface CreateLogArchiveArtifactsOptions {
  now?: () => Date;
  lookbackDays?: number;
  /** 测试或宿主可注入统一的 `.tcode` 业务数据根；默认读取 TCode 数据目录。 */
  tcodeDataRootDir?: string;
  /** CLI 仍把日志/配置/内存诊断写入用户主目录 `.tcode`；测试可注入隔离目录。 */
  legacyTcodeDataRootDir?: string;
}

interface LogArchiveSkippedFileEntry {
  absolutePath: string;
  archivePath: string;
  error: string;
}

interface ExportLogsDependencies {
  /** 确认框使用的界面语言，缺省为中文。 */
  locale?: Locale;
  /** 确认框挂靠的窗口；缺省时作为独立对话框弹出。 */
  parentWindow?: BrowserWindow | null;
  /** 导出前的内容确认，返回 false 表示用户取消；默认弹出原生确认框，测试可替换。 */
  confirmExport?: () => Promise<boolean>;
  now?: () => Date;
  getTCodeDataDir?: () => string;
  getExportLogStageDir?: () => string;
  getExportLogDir?: () => string;
  createLogArchiveArtifacts?: (
    sourceDir: string,
    options?: CreateLogArchiveArtifactsOptions,
  ) => Promise<LogArchiveArtifacts>;
  writeLogArchiveZip?: (
    outputPath: string,
    artifacts: LogArchiveArtifacts,
    options?: WriteLogArchiveZipOptions,
  ) => Promise<void>;
  writeLogArchiveDirectory?: (outputPath: string, artifacts: LogArchiveArtifacts) => Promise<void>;
  showItemInFolder?: (path: string) => Promise<void> | void;
}

interface WriteLogArchiveZipOptions {
  stageRootDir?: string;
}

function formatTimestamp(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
}

function normalizeArchivePath(path: string): string {
  return path.replaceAll("\\", "/");
}

function escapeRegExp(path: string): string {
  return path.replace(/[|\\{}()[\]^$+?.]/g, "\\$&");
}

function globPatternToRegExp(pattern: string): RegExp {
  const normalizedPattern = normalizeArchivePath(pattern);
  return new RegExp(`^${normalizedPattern.split("*").map(escapeRegExp).join(".*")}$`);
}

/**
 * Glob patterns to exclude from the exported log archive.
 * Each pattern is relative to the source directory being archived.
 */
const ZIP_EXCLUDE_PATTERNS: string[] = [];

const ZIP_EXCLUDE_REGEXES = ZIP_EXCLUDE_PATTERNS.map(globPatternToRegExp);
const RETIRED_ACP_RUNTIME_ARCHIVE_PATHS = [
  "acp-auth",
  "acp-config",
  "acp-stream-diagnostics",
  "acp-traffic-proxy",
] as const;
const HIGH_VOLUME_RUNTIME_ARCHIVE_PATHS = ["dev"] as const;
const DOCSHOT_ARCHIVE_PATH_PREFIXES = ["docshot-backup-"] as const;
const DOCSHOT_ARCHIVE_PATHS = ["docshot-assets"] as const;
const NON_LOG_STATE_ARCHIVE_PATHS = [
  "agent-config",
  "certs",
  "repo-snapshots",
  "repo-wiki",
  "sessions",
  "session-bindings",
  "checkpoints",
] as const;
const SENSITIVE_CREDENTIAL_ARCHIVE_FILE_NAMES = new Set(["credentials.json", ".credentials.json"]);
const EXCLUDED_ARCHIVE_DIRECTORY_NAMES = new Set(["debug"]);
const DEFAULT_LOG_EXPORT_LOOKBACK_DAYS = 3;
const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000;
const TEXT_DETECTION_SAMPLE_BYTES = 64 * 1024;
const EMPTY_BOM = Buffer.alloc(0);
const NON_TEXT_LOG_ARCHIVE_SKIP_REASON = "非文本文件无法脱敏，已从日志包中跳过";
const LOG_ARCHIVE_MAX_FILE_BYTES = 8 * 1024 * 1024;
const LOG_ARCHIVE_MAX_TOTAL_BYTES = 32 * 1024 * 1024;
const LOG_ARCHIVE_MAX_FILE_COUNT = 500;
const LOG_ARCHIVE_DECODE_SKIP_REASON = "日志文件编码无效，已从日志包中跳过";
const LOG_ARCHIVE_FILE_SIZE_SKIP_REASON = "文件超过 8 MiB 上限，已从日志包中跳过";
const LOG_ARCHIVE_TOTAL_SIZE_SKIP_REASON = "日志包总大小超过 32 MiB 上限，已从日志包中跳过";
const LOG_ARCHIVE_FILE_COUNT_SKIP_REASON = "日志文件数超过 500 个上限，已从日志包中跳过";

class LogArchiveDecodeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LogArchiveDecodeError";
  }
}

class LogArchiveBudgetExceededError extends Error {
  readonly limitKind: "file" | "total";

  constructor(limitKind: "file" | "total") {
    super(
      limitKind === "file"
        ? "Log archive file exceeded 8 MiB limit"
        : "Log archive total size exceeded 32 MiB limit",
    );
    this.name = "LogArchiveBudgetExceededError";
    this.limitKind = limitKind;
  }
}

type SupportedTextEncoding = "utf-8" | "utf-16le" | "utf-16be";

interface TextFileEncodingInfo {
  encoding: SupportedTextEncoding;
  bomLength: number;
  bomBytes: Buffer;
}

interface TextDecodingScore {
  preferredCharRatio: number;
  invalidCharRatio: number;
}

function detectUtf16EncodingByNullPattern(sample: Buffer): SupportedTextEncoding | null {
  if (sample.length < 4) {
    return null;
  }

  let evenByteCount = 0;
  let oddByteCount = 0;
  let evenNullCount = 0;
  let oddNullCount = 0;

  for (let index = 0; index < sample.length; index += 1) {
    if (index % 2 === 0) {
      evenByteCount += 1;
      if (sample[index] === 0) {
        evenNullCount += 1;
      }
      continue;
    }

    oddByteCount += 1;
    if (sample[index] === 0) {
      oddNullCount += 1;
    }
  }

  const evenNullRatio = evenNullCount / Math.max(evenByteCount, 1);
  const oddNullRatio = oddNullCount / Math.max(oddByteCount, 1);
  const likelyUtf16Ratio = 0.3;
  const noiseThreshold = 0.1;
  if (oddNullRatio >= likelyUtf16Ratio && evenNullRatio <= noiseThreshold) {
    return "utf-16le";
  }
  if (evenNullRatio >= likelyUtf16Ratio && oddNullRatio <= noiseThreshold) {
    return "utf-16be";
  }
  return null;
}

function isLikelyAsciiTextByte(byteValue: number): boolean {
  return (
    byteValue === 0x09 ||
    byteValue === 0x0a ||
    byteValue === 0x0d ||
    (byteValue >= 0x20 && byteValue <= 0x7e)
  );
}

function isPreferredTextCodePoint(codePoint: number): boolean {
  if (codePoint === 0x09 || codePoint === 0x0a || codePoint === 0x0d || codePoint === 0x20) {
    return true;
  }
  if (codePoint >= 0x20 && codePoint <= 0x7e) {
    return true;
  }
  if (codePoint >= 0x4e00 && codePoint <= 0x9fff) {
    return true;
  }
  if (codePoint >= 0x3400 && codePoint <= 0x4dbf) {
    return true;
  }
  if (codePoint >= 0x3000 && codePoint <= 0x303f) {
    return true;
  }
  if (codePoint >= 0xff00 && codePoint <= 0xffef) {
    return true;
  }
  if (codePoint >= 0x3040 && codePoint <= 0x30ff) {
    return true;
  }
  if (codePoint >= 0xac00 && codePoint <= 0xd7af) {
    return true;
  }
  return false;
}

function scoreDecodedTextForEncodingDetection(decodedText: string): TextDecodingScore {
  let totalCodePointCount = 0;
  let preferredCodePointCount = 0;
  let invalidCodePointCount = 0;

  for (const character of decodedText) {
    totalCodePointCount += 1;
    const codePoint = character.codePointAt(0) ?? 0;

    if (
      codePoint === 0xfffd ||
      codePoint === 0 ||
      codePoint === 0x7f ||
      (codePoint >= 0xd800 && codePoint <= 0xdfff) ||
      (codePoint <= 0x1f && codePoint !== 0x09 && codePoint !== 0x0a && codePoint !== 0x0d)
    ) {
      invalidCodePointCount += 1;
      continue;
    }
    if (isPreferredTextCodePoint(codePoint)) {
      preferredCodePointCount += 1;
    }
  }

  const denominator = Math.max(totalCodePointCount, 1);
  return {
    preferredCharRatio: preferredCodePointCount / denominator,
    invalidCharRatio: invalidCodePointCount / denominator,
  };
}

function detectUtf16EncodingByDecodedTextScore(sample: Buffer): SupportedTextEncoding | null {
  // 无 BOM 的纯 CJK UTF-16 没有 ASCII 零字节特征；样本过短或允许比例过低时，
  // 任意二进制字节对都可能被随机解码成 CJK 码点，必须要求足够长且近乎全部是文本码点。
  if (sample.length < 32) {
    return null;
  }

  const normalizedSampleLength = sample.length - (sample.length % 2);
  if (normalizedSampleLength < 4) {
    return null;
  }
  const normalizedSample = sample.subarray(0, normalizedSampleLength);

  const utf16LeScore = scoreDecodedTextForEncodingDetection(
    new TextDecoder("utf-16le").decode(normalizedSample),
  );
  const utf16BeScore = scoreDecodedTextForEncodingDetection(
    new TextDecoder("utf-16be").decode(normalizedSample),
  );

  const minimumPreferredCharRatio = 0.85;
  const maximumInvalidCharRatio = 0.05;
  const minimumPreferredCharRatioGap = 0.08;

  const utf16LeQualified =
    utf16LeScore.preferredCharRatio >= minimumPreferredCharRatio &&
    utf16LeScore.invalidCharRatio <= maximumInvalidCharRatio;
  const utf16BeQualified =
    utf16BeScore.preferredCharRatio >= minimumPreferredCharRatio &&
    utf16BeScore.invalidCharRatio <= maximumInvalidCharRatio;

  if (utf16LeQualified && !utf16BeQualified) {
    return "utf-16le";
  }
  if (utf16BeQualified && !utf16LeQualified) {
    return "utf-16be";
  }
  if (!utf16LeQualified && !utf16BeQualified) {
    return null;
  }

  const preferredRatioGap = Math.abs(
    utf16LeScore.preferredCharRatio - utf16BeScore.preferredCharRatio,
  );
  if (preferredRatioGap >= minimumPreferredCharRatioGap) {
    return utf16LeScore.preferredCharRatio > utf16BeScore.preferredCharRatio
      ? "utf-16le"
      : "utf-16be";
  }

  return utf16LeScore.invalidCharRatio <= utf16BeScore.invalidCharRatio ? "utf-16le" : "utf-16be";
}

const BINARY_FILE_SIGNATURES: ReadonlyArray<Buffer> = [
  Buffer.from("SQLite format 3\0", "latin1"),
  Buffer.from([0x37, 0x7f, 0x06, 0x82]),
  Buffer.from([0x37, 0x7f, 0x06, 0x83]),
  Buffer.from([0xd9, 0xd5, 0x05, 0xf9, 0x20, 0xa1, 0x63, 0xd7]),
  Buffer.from("MDMP", "ascii"),
  Buffer.from([0x7f, 0x45, 0x4c, 0x46]),
  Buffer.from([0xfe, 0xed, 0xfa, 0xce]),
  Buffer.from([0xfe, 0xed, 0xfa, 0xcf]),
  Buffer.from([0xce, 0xfa, 0xed, 0xfe]),
  Buffer.from([0xcf, 0xfa, 0xed, 0xfe]),
  Buffer.from("%PDF-", "ascii"),
  Buffer.from([0x89, 0x50, 0x4e, 0x47]),
  Buffer.from([0xff, 0xd8, 0xff]),
  Buffer.from("GIF87a", "ascii"),
  Buffer.from("GIF89a", "ascii"),
  Buffer.from([0x50, 0x4b, 0x03, 0x04]),
  Buffer.from([0x50, 0x4b, 0x05, 0x06]),
  Buffer.from([0x50, 0x4b, 0x07, 0x08]),
];

function hasBinaryFileSignature(sample: Buffer): boolean {
  return BINARY_FILE_SIGNATURES.some(
    (signature) =>
      sample.length >= signature.length && sample.subarray(0, signature.length).equals(signature),
  );
}

function isLikelyUtf8TextSample(sample: Buffer): boolean {
  if (sample.includes(0)) {
    return false;
  }
  try {
    // 采样可能截断末尾多字节字符；stream 模式允许末尾残片，但仍拒绝非法字节。
    const decoded = new TextDecoder("utf-8", { fatal: true }).decode(sample, { stream: true });
    for (const character of decoded) {
      const codePoint = character.codePointAt(0) ?? 0;
      if (
        (codePoint < 0x20 &&
          codePoint !== 0x09 &&
          codePoint !== 0x0a &&
          codePoint !== 0x0c &&
          codePoint !== 0x0d &&
          codePoint !== 0x1b) ||
        codePoint === 0x7f
      ) {
        return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}

function detectUtf16EncodingByAsciiPairPattern(sample: Buffer): SupportedTextEncoding | null {
  if (sample.length < 4) {
    return null;
  }

  let utf16LeRunLength = 0;
  let utf16BeRunLength = 0;
  let utf16LeAsciiRunScore = 0;
  let utf16BeAsciiRunScore = 0;

  // CJK 文本里会出现“单个码元低字节刚好是 0”的情况（如 U+4E00），
  // 直接统计 `0x00 + ASCII` 配对会把这些离散噪声误判成另一端字节序。
  // 这里改为统计“连续 ASCII-零字节 run”，只把成段英文 token（api key/header）作为有效信号。
  const flushRunScore = (runLength: number): number => (runLength >= 3 ? runLength : 0);

  for (let index = 0; index + 1 < sample.length; index += 2) {
    const leftByte = sample[index] ?? 0;
    const rightByte = sample[index + 1] ?? 0;

    if (rightByte === 0 && isLikelyAsciiTextByte(leftByte)) {
      utf16LeRunLength += 1;
      utf16BeAsciiRunScore += flushRunScore(utf16BeRunLength);
      utf16BeRunLength = 0;
      continue;
    }
    if (leftByte === 0 && isLikelyAsciiTextByte(rightByte)) {
      utf16BeRunLength += 1;
      utf16LeAsciiRunScore += flushRunScore(utf16LeRunLength);
      utf16LeRunLength = 0;
      continue;
    }

    utf16LeAsciiRunScore += flushRunScore(utf16LeRunLength);
    utf16BeAsciiRunScore += flushRunScore(utf16BeRunLength);
    utf16LeRunLength = 0;
    utf16BeRunLength = 0;
  }

  utf16LeAsciiRunScore += flushRunScore(utf16LeRunLength);
  utf16BeAsciiRunScore += flushRunScore(utf16BeRunLength);

  const minimumAsciiRunScore = 6;
  const dominanceRatio = 1.5;
  if (
    utf16LeAsciiRunScore >= minimumAsciiRunScore &&
    utf16LeAsciiRunScore >= utf16BeAsciiRunScore * dominanceRatio
  ) {
    return "utf-16le";
  }
  if (
    utf16BeAsciiRunScore >= minimumAsciiRunScore &&
    utf16BeAsciiRunScore >= utf16LeAsciiRunScore * dominanceRatio
  ) {
    return "utf-16be";
  }
  return null;
}

function detectTextFileEncoding(sample: Buffer): TextFileEncodingInfo | null {
  if (sample.length === 0) {
    return { encoding: "utf-8", bomLength: 0, bomBytes: EMPTY_BOM };
  }

  if (sample.length >= 3 && sample[0] === 0xef && sample[1] === 0xbb && sample[2] === 0xbf) {
    return {
      encoding: "utf-8",
      bomLength: 3,
      bomBytes: Buffer.from([0xef, 0xbb, 0xbf]),
    };
  }

  if (sample.length >= 2 && sample[0] === 0xff && sample[1] === 0xfe) {
    return {
      encoding: "utf-16le",
      bomLength: 2,
      bomBytes: Buffer.from([0xff, 0xfe]),
    };
  }
  if (sample.length >= 2 && sample[0] === 0xfe && sample[1] === 0xff) {
    return {
      encoding: "utf-16be",
      bomLength: 2,
      bomBytes: Buffer.from([0xfe, 0xff]),
    };
  }

  if (hasBinaryFileSignature(sample)) {
    return null;
  }

  if (isLikelyUtf8TextSample(sample)) {
    return { encoding: "utf-8", bomLength: 0, bomBytes: EMPTY_BOM };
  }

  // CJK 占比高的 UTF-16 无 BOM 文本，空字节比例可能很低，
  // 仅靠 null-ratio 会被误判为“非文本”并走原样复制，导致敏感字段漏脱敏。
  // 这里增加“ASCII-零字节对”兜底检测（例如 `OPENAI_API_KEY=\r\n`），覆盖真实日志中的混合文本场景。
  const utf16Encoding =
    detectUtf16EncodingByAsciiPairPattern(sample) ??
    detectUtf16EncodingByNullPattern(sample) ??
    detectUtf16EncodingByDecodedTextScore(sample);
  if (!utf16Encoding) {
    // 无 BOM 且不含空字节的 UTF-16 文本，在纯 CJK 内容里经常出现。
    // 这类样本 UTF-8 fatal decode 会失败；此时按 UTF-8 处理会产生乱码并漏掉敏感字段匹配。
    // 兜底策略：UTF-8 合法则按 UTF-8，非法且无法识别成 UTF-16 时才视为二进制。
    if (isLikelyUtf8TextSample(sample)) {
      return { encoding: "utf-8", bomLength: 0, bomBytes: EMPTY_BOM };
    }
    return null;
  }
  return { encoding: utf16Encoding, bomLength: 0, bomBytes: EMPTY_BOM };
}

async function readFileSampleFromHandle(
  fileHandle: FileHandle,
  sampleBytes = TEXT_DETECTION_SAMPLE_BYTES,
): Promise<Buffer> {
  const buffer = Buffer.alloc(sampleBytes);
  const { bytesRead } = await fileHandle.read(buffer, 0, sampleBytes, 0);
  return buffer.subarray(0, bytesRead);
}

function encodeTextWithEncoding(text: string, encoding: SupportedTextEncoding): Buffer {
  if (encoding === "utf-8") {
    return Buffer.from(text, "utf-8");
  }
  if (encoding === "utf-16le") {
    return Buffer.from(text, "utf16le");
  }
  const encodedBuffer = Buffer.from(text, "utf16le");
  encodedBuffer.swap16();
  return encodedBuffer;
}

const PRIVATE_KEY_HEADER_LINE_REGEX = /^[A-Za-z][A-Za-z0-9-]*:[^\r\n]*$/u;
const PRIVATE_KEY_BODY_LINE_REGEX = /^[A-Za-z0-9+/]+={0,2}$/u;
const PRIVATE_KEY_END_LINE_REGEX = /^-----END [A-Z0-9 ]*PRIVATE KEY-----[ \t]*$/u;

// 已有正文后再遇空行，按行长识别续行，避免把后续的短日志词当作私钥。
function isStandardPrivateKeyBodyLine(content: string): boolean {
  return content.length >= 32 && content.length % 4 === 0;
}

/**
 * 处理 EOF 仍未闭合的私钥块：保留共享规则对普通单行误报的处理，
 * 同时把 BEGIN 后连续的 PEM 头（含未知头字段）和正文行整段替换，避免正文残留到导出包。
 */
function redactUnclosedPrivateKeyBlock(
  block: string,
  sanitizeChunk: (chunk: string) => string,
): string {
  const lines = block.match(/.*?(?:\r\n|\n|\r|$)/gs)?.filter((line) => line.length > 0) ?? [];
  if (lines.length === 0) return "";

  let consumedLineCount = 1;
  let candidateLineCount = 1;
  let afterBodyGap = false;
  let headersAllowed = true;
  let hasBody = false;
  while (candidateLineCount < lines.length) {
    const rawLine = lines[candidateLineCount] ?? "";
    const content = rawLine.replace(/(?:\r\n|\n|\r)$/u, "").trim();
    if (content.length === 0) {
      // 头字段后的空行是正文分隔符。首行可能因日志轮转被截短，不能在此要求完整行长。
      afterBodyGap = hasBody;
      headersAllowed = false;
      candidateLineCount += 1;
      continue;
    }
    const isEnd = PRIVATE_KEY_END_LINE_REGEX.test(content);
    if (isEnd) {
      consumedLineCount = candidateLineCount + 1;
      candidateLineCount += 1;
      break;
    }
    if (headersAllowed && PRIVATE_KEY_HEADER_LINE_REGEX.test(content)) {
      consumedLineCount = candidateLineCount + 1;
      candidateLineCount += 1;
      continue;
    }
    if (
      PRIVATE_KEY_BODY_LINE_REGEX.test(content) &&
      (!afterBodyGap || isStandardPrivateKeyBodyLine(content))
    ) {
      headersAllowed = false;
      hasBody = true;
      afterBodyGap = false;
      consumedLineCount = candidateLineCount + 1;
      candidateLineCount += 1;
      continue;
    }
    break;
  }

  const consumed = lines.slice(0, consumedLineCount).join("");
  const remaining = lines.slice(consumedLineCount).join("");
  const lineEnding = consumed.match(/(\r\n|\n|\r)$/u)?.[1] ?? "";
  const placeholder = sanitizeChunk("-----BEGIN PRIVATE KEY-----");
  return `${placeholder}${lineEnding}${remaining}`;
}

/**
 * 创建流式日志脱敏变换：按完整行切分，并把未闭合的私钥块暂存到 END 或 EOF 再统一交给共享实现。
 * 这样跨 chunk 的私钥块不会因为只看到 BEGIN 行而被拆开处理。
 */
export function createSensitiveContentSanitizerTransform(
  encoding: SupportedTextEncoding,
  sanitizeChunk: (chunk: string) => string = sanitizeSensitiveLogChunk,
  limits: {
    maxOutputBytes?: number;
    limitKind?: "file" | "total";
    onOutputBytes?: (bytes: number) => void;
  } = {},
): Transform {
  // 正式转换必须使用 fatal 解码：样本合法但后续字节非法时不能以替换字符继续脱敏并导出。
  const decoder = new TextDecoder(encoding, { fatal: true });
  let pendingLine = "";
  let pendingPrivateKeyBlock = "";
  let privateKeyBlockOpen = false;
  let pendingSanitizeText = "";
  let outputBytes = 0;

  const sanitizeAndEncode = (text: string): Buffer =>
    encodeTextWithEncoding(sanitizeChunk(text), encoding);

  const acceptOutput = (output: Buffer): Buffer => {
    if (
      limits.maxOutputBytes !== undefined &&
      outputBytes + output.byteLength > limits.maxOutputBytes
    ) {
      throw new LogArchiveBudgetExceededError(limits.limitKind ?? "file");
    }
    outputBytes += output.byteLength;
    limits.onOutputBytes?.(output.byteLength);
    return output;
  };

  const appendCompleteLine = (line: string): void => {
    if (privateKeyBlockOpen) {
      pendingPrivateKeyBlock += line;
      privateKeyBlockOpen = scanPrivateKeyBlockOpenState(line, true);
      if (!privateKeyBlockOpen) {
        pendingSanitizeText += pendingPrivateKeyBlock;
        pendingPrivateKeyBlock = "";
      }
      return;
    }
    if (scanPrivateKeyBlockOpenState(line, false)) {
      privateKeyBlockOpen = true;
      pendingPrivateKeyBlock = line;
      return;
    }
    pendingSanitizeText += line;
  };

  return new Transform({
    transform(chunk, _chunkEncoding, callback) {
      try {
        const rawChunk = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        const decodedChunk = decoder.decode(rawChunk, { stream: true });
        pendingLine += decodedChunk;
        let lineStart = 0;
        for (let index = 0; index < pendingLine.length; index += 1) {
          const char = pendingLine[index];
          const isCompleteLine =
            char === "\n" ||
            (char === "\r" && index + 1 < pendingLine.length && pendingLine[index + 1] !== "\n");
          if (!isCompleteLine) {
            continue;
          }
          const line = pendingLine.slice(lineStart, index + 1);
          lineStart = index + 1;
          appendCompleteLine(line);
        }
        pendingLine = pendingLine.slice(lineStart);

        if (pendingSanitizeText.length === 0) {
          callback();
          return;
        }
        const output = acceptOutput(sanitizeAndEncode(pendingSanitizeText));
        pendingSanitizeText = "";
        callback(null, output);
      } catch (error) {
        callback(toSanitizerCallbackError(error));
      }
    },
    flush(callback) {
      try {
        const remainingContent = `${pendingLine}${decoder.decode()}`;
        pendingLine = "";
        if (pendingPrivateKeyBlock.length > 0) {
          pendingSanitizeText += redactUnclosedPrivateKeyBlock(
            pendingPrivateKeyBlock + remainingContent,
            sanitizeChunk,
          );
          pendingPrivateKeyBlock = "";
          privateKeyBlockOpen = false;
        } else if (remainingContent.length > 0) {
          appendCompleteLine(remainingContent);
          if (pendingPrivateKeyBlock.length > 0) {
            pendingSanitizeText += redactUnclosedPrivateKeyBlock(
              pendingPrivateKeyBlock,
              sanitizeChunk,
            );
            pendingPrivateKeyBlock = "";
            privateKeyBlockOpen = false;
          }
        }
        if (pendingSanitizeText.length === 0) {
          callback();
          return;
        }
        const output = acceptOutput(sanitizeAndEncode(pendingSanitizeText));
        pendingSanitizeText = "";
        callback(null, output);
      } catch (error) {
        callback(toSanitizerCallbackError(error));
      }
    },
  });
}

function toSanitizerCallbackError(error: unknown): Error {
  if (error instanceof LogArchiveBudgetExceededError) return error;
  return new LogArchiveDecodeError(formatErrorMessage(error));
}

/**
 * 将文本日志流式脱敏后写入目标文件；任何脱敏或写入失败都会删除目标文件并向上抛出，
 * 保证失败时不会留下包含原文的半成品。
 */
export async function sanitizeTextLogFileToDestination(
  sourcePath: string,
  destinationPath: string,
  encodingInfo: TextFileEncodingInfo,
  sanitizeChunk: (chunk: string) => string = sanitizeSensitiveLogChunk,
): Promise<void> {
  const sourceHandle = await open(sourcePath, "r");
  try {
    await sanitizeTextLogFileHandleToDestination(
      sourceHandle,
      destinationPath,
      encodingInfo,
      sanitizeChunk,
    );
  } finally {
    await sourceHandle.close().catch(() => {});
  }
}

async function sanitizeTextLogFileHandleToDestination(
  sourceHandle: FileHandle,
  destinationPath: string,
  encodingInfo: TextFileEncodingInfo,
  sanitizeChunk: (chunk: string) => string = sanitizeSensitiveLogChunk,
  options: { maxOutputBytes?: number; limitKind?: "file" | "total" } = {},
): Promise<{ bytesWritten: number }> {
  const readStream = sourceHandle.createReadStream({
    start: encodingInfo.bomLength,
    autoClose: false,
  });

  let bodyBytes = 0;
  const bodyLimit =
    options.maxOutputBytes === undefined
      ? undefined
      : options.maxOutputBytes - encodingInfo.bomLength;
  if (bodyLimit !== undefined && bodyLimit < 0) {
    throw new LogArchiveBudgetExceededError(options.limitKind ?? "file");
  }

  // 目标文件独占创建：导出期间即使有同名文件被并发放入，也不能截断覆盖。
  const destinationHandle = await open(destinationPath, "wx");
  const writeStream = destinationHandle.createWriteStream({ autoClose: true });

  try {
    if (encodingInfo.bomLength > 0) {
      writeStream.write(encodingInfo.bomBytes);
    }
    await pipeline(
      readStream,
      createSensitiveContentSanitizerTransform(encodingInfo.encoding, sanitizeChunk, {
        maxOutputBytes: bodyLimit,
        limitKind: options.limitKind,
        onOutputBytes: (bytes) => {
          bodyBytes += bytes;
        },
      }),
      writeStream,
    );
  } catch (error) {
    await destinationHandle.close().catch(() => {});
    await rm(destinationPath, { force: true }).catch(() => {});
    throw error;
  }
  return { bytesWritten: encodingInfo.bomLength + bodyBytes };
}

function isExcludedCachePath(relativePath: string): boolean {
  const normalizedRelativePath = normalizeArchivePath(relativePath);
  return (
    normalizedRelativePath === "Library/Caches" ||
    normalizedRelativePath.startsWith("Library/Caches/")
  );
}

function isRetiredAcpRuntimePath(relativePath: string): boolean {
  const normalizedRelativePath = normalizeArchivePath(relativePath);
  return RETIRED_ACP_RUNTIME_ARCHIVE_PATHS.some(
    (archivePath) =>
      normalizedRelativePath === archivePath ||
      normalizedRelativePath.startsWith(`${archivePath}/`),
  );
}

function isHighVolumeRuntimeArchivePath(relativePath: string): boolean {
  const normalizedRelativePath = normalizeArchivePath(relativePath);
  return HIGH_VOLUME_RUNTIME_ARCHIVE_PATHS.some(
    (archivePath) =>
      normalizedRelativePath === archivePath ||
      normalizedRelativePath.startsWith(`${archivePath}/`),
  );
}

function isDocshotArchivePath(relativePath: string): boolean {
  const normalizedRelativePath = normalizeArchivePath(relativePath);
  const firstSegment = normalizedRelativePath.split("/")[0] ?? "";
  if (DOCSHOT_ARCHIVE_PATHS.includes(firstSegment as (typeof DOCSHOT_ARCHIVE_PATHS)[number])) {
    return true;
  }
  return DOCSHOT_ARCHIVE_PATH_PREFIXES.some((prefix) => firstSegment.startsWith(prefix));
}

function isNonLogStateArchivePath(relativePath: string): boolean {
  const normalizedRelativePath = normalizeArchivePath(relativePath);
  return NON_LOG_STATE_ARCHIVE_PATHS.some(
    (archivePath) =>
      normalizedRelativePath === archivePath ||
      normalizedRelativePath.startsWith(`${archivePath}/`),
  );
}

function isSensitiveCredentialArchivePath(relativePath: string): boolean {
  const normalizedRelativePath = normalizeArchivePath(relativePath).toLowerCase();
  const fileName = normalizedRelativePath.split("/").at(-1) ?? "";
  return SENSITIVE_CREDENTIAL_ARCHIVE_FILE_NAMES.has(fileName);
}

function isExcludedDirectoryArchivePath(relativePath: string): boolean {
  const normalizedRelativePath = normalizeArchivePath(relativePath).toLowerCase();
  return normalizedRelativePath
    .split("/")
    .some((segment) => EXCLUDED_ARCHIVE_DIRECTORY_NAMES.has(segment));
}

function isExcludedRelativePath(relativePath: string): boolean {
  const normalizedRelativePath = normalizeArchivePath(relativePath);
  // 完整日志导出过去只做内容脱敏，仍会把 credentials.json 文件本身放进包。
  // 凭据存储文件不是排障日志，且不同提供商可能复用同名文件；因此在收集清单阶段按文件名跳过。
  if (isSensitiveCredentialArchivePath(normalizedRelativePath)) {
    return true;
  }
  // debug 目录通常是模型/运行时高频轨迹，不是用户要交付的日志包材料。
  // 过去显式收集 ~/.tcode/cli/debug 会把这类上下文带进手动导出和反馈完整日志，这里按目录段统一跳过。
  if (isExcludedDirectoryArchivePath(normalizedRelativePath)) {
    return true;
  }
  if (isNonLogStateArchivePath(normalizedRelativePath)) {
    return true;
  }
  // ~/.tcode/v2/dev 保存 stdio-traffic 等高频协议流，真实机器上会累计到 GB 级。
  // 远超反馈附件的大小上限，不应随诊断包带出。
  if (isHighVolumeRuntimeArchivePath(normalizedRelativePath)) {
    return true;
  }
  // docshot 历史备份和素材目录体积可达 GB 级，
  // 且不属于用户反馈所需的诊断日志。
  if (isDocshotArchivePath(normalizedRelativePath)) {
    return true;
  }
  // ACP runtime 目录已退役，老用户数据里仍可能残留数百 MB 抓包和旧鉴权文件。
  // 当前运行态配置已经迁到 agent-config；继续导出这些旧目录会让导出长时间无反馈，还可能带出旧代理证书私钥。
  if (isRetiredAcpRuntimePath(normalizedRelativePath)) {
    return true;
  }
  // Library/Caches 是运行时缓存，不是排障所需日志；导出它只会放大日志包。
  if (isExcludedCachePath(normalizedRelativePath)) {
    return true;
  }

  return ZIP_EXCLUDE_REGEXES.some((pattern) => pattern.test(normalizedRelativePath));
}

function shouldApplyLogExportRetention(archivePath: string): boolean {
  const normalizedArchivePath = normalizeArchivePath(archivePath);
  if (
    normalizedArchivePath.startsWith("logs/") ||
    normalizedArchivePath.startsWith(".tcode/cli/log/") ||
    normalizedArchivePath.startsWith(".tcode/cli-home/log/")
  ) {
    return true;
  }

  return false;
}

async function filterRecentLogArchiveFiles(
  files: LogArchiveFileEntry[],
  options: CreateLogArchiveArtifactsOptions = {},
): Promise<LogArchiveFileEntry[]> {
  const lookbackDays = options.lookbackDays ?? DEFAULT_LOG_EXPORT_LOOKBACK_DAYS;
  if (lookbackDays <= 0) {
    return files;
  }

  const now = options.now ?? (() => new Date());
  const cutoffMs = now().getTime() - lookbackDays * MILLISECONDS_PER_DAY;
  const recentFiles: LogArchiveFileEntry[] = [];

  for (const file of files) {
    if (!shouldApplyLogExportRetention(file.archivePath)) {
      recentFiles.push(file);
      continue;
    }

    const fileStats = await lstat(file.absolutePath).catch(() => null);
    // 导出日志过去按目录全量打包，长时间运行后旧 diagnostics 会把日志包放大到数百 MB。
    // 这里仅对“可由时间窗口复现现场”的日志类文件按 mtime 保留近 3 天；
    // settings 等排障配置不参与过滤，避免久未修改但仍影响当前行为的配置丢失。
    if (fileStats?.isFile() && !fileStats.isSymbolicLink() && fileStats.mtimeMs >= cutoffMs) {
      recentFiles.push(file);
    }
  }

  return recentFiles;
}

function createAboutContent(): string {
  const snapshot = createAboutSnapshot({ buildMetadata: readBuildMetadata() });
  return formatAboutDetail(snapshot);
}

function formatErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function logSkippedLogArchiveDirectory(
  absolutePath: string,
  archivePath: string,
  error: unknown,
): void {
  logger.warn("[export-logs] 日志目录不可读，已在导出时自动跳过", {
    absolutePath,
    archivePath,
    error: formatErrorMessage(error),
  });
}

async function walkLogArchiveDirectory(
  absoluteDir: string,
  relativeDir: string,
  visitedDirs: Set<string>,
  files: LogArchiveFileEntry[],
  rootDir?: string,
): Promise<void> {
  const resolvedDir = await realpath(absoluteDir).catch(() => absoluteDir);
  if (visitedDirs.has(resolvedDir)) {
    return;
  }
  visitedDirs.add(resolvedDir);

  const dirents = await readdir(absoluteDir, { withFileTypes: true }).catch((error: unknown) => {
    // 用户目录下的日志来源可能包含被系统或第三方 CLI 限制权限的子目录。
    // 单个目录 scandir 失败时跳过该目录，避免一次 EACCES 把整个日志包导出中断。
    logSkippedLogArchiveDirectory(absoluteDir, relativeDir, error);
    return null;
  });
  if (!dirents) {
    return;
  }
  dirents.sort((left, right) => left.name.localeCompare(right.name));

  for (const dirent of dirents) {
    const archivePath = relativeDir ? posix.join(relativeDir, dirent.name) : dirent.name;
    if (isExcludedRelativePath(archivePath)) {
      continue;
    }

    const absolutePath = join(absoluteDir, dirent.name);
    if (dirent.isDirectory()) {
      await walkLogArchiveDirectory(absolutePath, archivePath, visitedDirs, files, rootDir);
      continue;
    }

    if (dirent.isFile()) {
      const fileStats = await lstat(absolutePath, { bigint: true }).catch(() => null);
      if (!fileStats?.isFile() || fileStats.isSymbolicLink()) continue;
      files.push({
        absolutePath,
        archivePath,
        ...(rootDir ? { rootDir } : {}),
        identity: createLogArchiveFileIdentity(fileStats),
      });
      continue;
    }

    // 符号链接/重解析点不属于日志根目录内的真实文件，跳过以免把任意可读文件带入日志包。
  }
}

async function collectLogArchiveFilesFromDirectory(
  absoluteDir: string,
  relativeDir: string,
  visitedDirs: Set<string>,
  files: LogArchiveFileEntry[],
  rootDir?: string,
): Promise<void> {
  const directoryStats = await lstat(absoluteDir).catch(() => null);
  if (!directoryStats?.isDirectory() || directoryStats.isSymbolicLink()) {
    return;
  }

  const resolvedRootDir = rootDir ?? (await realpath(absoluteDir).catch(() => null)) ?? undefined;
  await walkLogArchiveDirectory(absoluteDir, relativeDir, visitedDirs, files, resolvedRootDir);
}

async function isDirectoryWithoutSymlinkComponents(
  baseDir: string,
  targetDir: string,
): Promise<boolean> {
  const resolvedBase = await lstat(baseDir).catch(() => null);
  if (!resolvedBase?.isDirectory() || resolvedBase.isSymbolicLink()) return false;
  const relativePath = relative(baseDir, targetDir);
  if (relativePath === "") return true;
  if (
    relativePath === ".." ||
    relativePath.startsWith("..\\") ||
    relativePath.startsWith("../") ||
    isAbsolute(relativePath)
  ) {
    return false;
  }
  let current = baseDir;
  for (const segment of relativePath.split(/[\\/]/u).filter(Boolean)) {
    current = join(current, segment);
    const stats = await lstat(current).catch(() => null);
    if (!stats?.isDirectory() || stats.isSymbolicLink()) return false;
  }
  return true;
}

/**
 * 按文件名白名单收集单层目录，不递归。用于运行目录这类"诊断文件与凭据同放"的场景：
 * 递归收集会把 .tokens 之类的机密带进用户会转发出去的日志包，而 EXCLUDED 名单是
 * 事后补救、天然滞后。白名单则默认拒绝——目录里以后多出什么都不会跟着漏出去。
 */
async function collectLogArchiveFilesByName(
  absoluteDir: string,
  relativeDir: string,
  isCollectableFileName: (fileName: string) => boolean,
  files: LogArchiveFileEntry[],
  rootDir?: string,
): Promise<void> {
  const directoryStats = await lstat(absoluteDir).catch(() => null);
  if (!directoryStats?.isDirectory() || directoryStats.isSymbolicLink()) {
    return;
  }
  const dirents = await readdir(absoluteDir, { withFileTypes: true }).catch(() => null);
  if (!dirents) {
    return;
  }
  dirents.sort((left, right) => left.name.localeCompare(right.name));
  for (const dirent of dirents) {
    if (!dirent.isFile() || dirent.isSymbolicLink() || !isCollectableFileName(dirent.name)) {
      continue;
    }
    await collectLogArchiveFile(
      join(absoluteDir, dirent.name),
      posix.join(relativeDir, dirent.name),
      files,
      rootDir,
    );
  }
}

async function collectLogArchiveFile(
  absolutePath: string,
  archivePath: string,
  files: LogArchiveFileEntry[],
  rootDir?: string,
): Promise<void> {
  if (isExcludedRelativePath(archivePath)) {
    return;
  }
  const fileStats = await lstat(absolutePath, { bigint: true }).catch(() => null);
  if (!fileStats?.isFile() || fileStats.isSymbolicLink()) {
    return;
  }
  files.push({
    absolutePath,
    archivePath,
    ...(rootDir ? { rootDir } : {}),
    identity: createLogArchiveFileIdentity(fileStats),
  });
}

export async function collectLogArchiveFiles(sourceDir: string): Promise<LogArchiveFileEntry[]> {
  const files: LogArchiveFileEntry[] = [];
  const visitedDirs = new Set<string>();
  await collectLogArchiveFilesFromDirectory(sourceDir, "", visitedDirs, files);
  files.sort((left, right) => left.archivePath.localeCompare(right.archivePath));
  return files;
}

export async function createLogArchiveArtifacts(
  sourceDir: string,
  options: CreateLogArchiveArtifactsOptions = {},
): Promise<LogArchiveArtifacts> {
  const files: LogArchiveFileEntry[] = [];
  const visitedDirs = new Set<string>();
  const tcodeDataRootDir = options.tcodeDataRootDir ?? getTCodeDataRootDir();
  const legacyTcodeDataRootDir = options.legacyTcodeDataRootDir ?? join(homedir(), ".tcode");

  await collectLogArchiveFilesFromDirectory(sourceDir, "", visitedDirs, files);

  // CLI 日志与配置位于统一业务数据根的 `cli` 下，自定义数据目录后仍能导出实际使用的位置。
  // 固定收集根及其所有子目录都要逐级拒绝符号链接/联接，避免白名单目录被替换成目录外链接。
  await collectCliArchiveArtifacts({
    baseRootDir: tcodeDataRootDir,
    archivePrefix: ".tcode/cli",
    includeRollout: true,
    visitedDirs,
    files,
  });
  if (!areSameFileSystemPath(tcodeDataRootDir, legacyTcodeDataRootDir)) {
    // CLI logger、用户 config.json 与内存诊断仍写入 HOME 的 `.tcode/cli`；自定义数据根时
    // 同时收集旧根下的真实产物，并用独立归档前缀避免与统一数据根中的文件冲突。
    await collectCliArchiveArtifacts({
      baseRootDir: legacyTcodeDataRootDir,
      archivePrefix: ".tcode/cli-home",
      includeRollout: false,
      visitedDirs,
      files,
    });
  }

  // Computer Use Helper 的结构化诊断必须进日志包，同目录下有 .tokens broker 凭据，
  // 因此按文件名白名单只收 *.exit.log。统一数据根与 HOME 旧根都可能成为实际运行根。
  await collectCuaHelperRunArtifacts({
    baseRootDir: tcodeDataRootDir,
    archivePrefix: posix.join(".tcode", "computer-use", "run"),
    files,
  });
  if (!areSameFileSystemPath(tcodeDataRootDir, legacyTcodeDataRootDir)) {
    await collectCuaHelperRunArtifacts({
      baseRootDir: legacyTcodeDataRootDir,
      archivePrefix: posix.join(".tcode", "computer-use-home", "run"),
      files,
    });
  }
  // Computer Use 宿主按运行时 socket 目录决定退出日志位置；该目录可能位于
  // XDG_RUNTIME_DIR、系统临时目录或 LOCALAPPDATA，单独按白名单补充收集。
  await collectCuaHelperSocketRunArtifacts(files);

  const recentFiles = await filterRecentLogArchiveFiles(files, options);
  recentFiles.sort((left, right) => left.archivePath.localeCompare(right.archivePath));

  return {
    files: recentFiles,
    aboutContent: createAboutContent(),
  };
}

function areSameFileSystemPath(left: string, right: string): boolean {
  const normalize = (value: string) => {
    const resolved = resolve(value);
    return process.platform === "win32" ? resolved.toLowerCase() : resolved;
  };
  return normalize(left) === normalize(right);
}

async function collectCuaHelperRunArtifacts(input: {
  baseRootDir: string;
  archivePrefix: string;
  files: LogArchiveFileEntry[];
}): Promise<void> {
  const cuaHelperRunDir = getCuaHelperRunDir(input.baseRootDir);
  const canonicalRootDir = await realpath(input.baseRootDir).catch(() => null);
  if (
    !canonicalRootDir ||
    !(await isDirectoryWithoutSymlinkComponents(input.baseRootDir, cuaHelperRunDir))
  ) {
    return;
  }
  await collectLogArchiveFilesByName(
    cuaHelperRunDir,
    input.archivePrefix,
    isCuaHelperDiagnosticFileName,
    input.files,
    canonicalRootDir,
  );
}

async function collectCuaHelperSocketRunArtifacts(files: LogArchiveFileEntry[]): Promise<void> {
  const socketPath = resolveBrokerSocketPath();
  if (process.platform === "win32" || socketPath.startsWith("\\\\")) return;
  const socketDir = dirname(socketPath);
  const directoryStats = await lstat(socketDir).catch(() => null);
  if (!directoryStats?.isDirectory() || directoryStats.isSymbolicLink()) return;
  const canonicalDir = await realpath(socketDir).catch(() => null);
  if (!canonicalDir) return;
  await collectLogArchiveFilesByName(
    socketDir,
    posix.join(".tcode", "computer-use", "socket-run"),
    isCuaHelperDiagnosticFileName,
    files,
    canonicalDir,
  );
}

async function collectCliArchiveArtifacts(input: {
  baseRootDir: string;
  archivePrefix: string;
  includeRollout: boolean;
  visitedDirs: Set<string>;
  files: LogArchiveFileEntry[];
}): Promise<void> {
  const { baseRootDir, archivePrefix, includeRollout, visitedDirs, files } = input;
  const tcodeCliDir = getTCodeCliDir(baseRootDir);
  if (!(await isDirectoryWithoutSymlinkComponents(baseRootDir, tcodeCliDir))) return;
  const canonicalRootDir = await realpath(baseRootDir).catch(() => null);
  if (!canonicalRootDir) return;

  const tcodeCliLogDir = join(tcodeCliDir, "log");
  if (await isDirectoryWithoutSymlinkComponents(baseRootDir, tcodeCliLogDir)) {
    await collectLogArchiveFilesFromDirectory(
      tcodeCliLogDir,
      posix.join(archivePrefix, "log"),
      visitedDirs,
      files,
      canonicalRootDir,
    );
  }
  const memoryDiagnosticsDir = join(tcodeCliDir, CLI_MEMORY_DIAGNOSTIC_DIRECTORY);
  if (await isDirectoryWithoutSymlinkComponents(baseRootDir, memoryDiagnosticsDir)) {
    await collectLogArchiveFilesByName(
      memoryDiagnosticsDir,
      posix.join(archivePrefix, CLI_MEMORY_DIAGNOSTIC_DIRECTORY),
      (name) => CLI_MEMORY_FILE_PATTERN.test(name),
      files,
      canonicalRootDir,
    );
  }
  // 排查 agent CLI 问题还需要它的运行配置与模型 IO 轨迹。
  // config.json 是当前生效配置；rollout 是 model-io 调用轨迹，二者都按固定根逐级校验。
  await collectLogArchiveFile(
    join(tcodeCliDir, "config.json"),
    posix.join(archivePrefix, "config.json"),
    files,
    canonicalRootDir,
  );
  if (includeRollout) {
    const rolloutDir = join(tcodeCliDir, "rollout");
    if (await isDirectoryWithoutSymlinkComponents(baseRootDir, rolloutDir)) {
      await collectLogArchiveFilesFromDirectory(
        rolloutDir,
        posix.join(archivePrefix, "rollout"),
        visitedDirs,
        files,
        canonicalRootDir,
      );
    }
  }
}

async function copyLogArchiveFilesToDirectory(
  outputPath: string,
  files: LogArchiveFileEntry[],
  cleanup?: { createdFiles: string[]; createdDirs: Set<string> },
): Promise<LogArchiveSkippedFileEntry[]> {
  const skippedFiles: LogArchiveSkippedFileEntry[] = [];
  let copiedFileCount = 0;
  let copiedTotalBytes = 0;

  for (const file of files) {
    const destinationPath = join(outputPath, ...file.archivePath.split("/"));
    const destinationExists = await lstat(destinationPath)
      .then(() => true)
      .catch(() => false);
    if (destinationExists) {
      skippedFiles.push({
        absolutePath: file.absolutePath,
        archivePath: file.archivePath,
        error: "目标文件已存在，已跳过以免覆盖",
      });
      continue;
    }

    const sourceStats = await lstat(file.absolutePath, { bigint: true }).catch((error: unknown) => {
      skippedFiles.push({
        absolutePath: file.absolutePath,
        archivePath: file.archivePath,
        error: formatErrorMessage(error),
      });
      return null;
    });
    if (!sourceStats?.isFile() || sourceStats.isSymbolicLink()) {
      if (sourceStats) {
        skippedFiles.push({
          absolutePath: file.absolutePath,
          archivePath: file.archivePath,
          error: "符号链接或非普通文件，已从日志包中跳过",
        });
      }
      continue;
    }
    if (file.rootDir && !(await isPathParentWithinRoot(file.absolutePath, file.rootDir))) {
      skippedFiles.push({
        absolutePath: file.absolutePath,
        archivePath: file.archivePath,
        error: "父目录在导出期间被替换，已从日志包中跳过",
      });
      continue;
    }
    const sourceSize = Number(sourceStats.size);
    if (copiedFileCount >= LOG_ARCHIVE_MAX_FILE_COUNT) {
      skippedFiles.push({
        absolutePath: file.absolutePath,
        archivePath: file.archivePath,
        error: LOG_ARCHIVE_FILE_COUNT_SKIP_REASON,
      });
      continue;
    }
    if (sourceSize > LOG_ARCHIVE_MAX_FILE_BYTES) {
      skippedFiles.push({
        absolutePath: file.absolutePath,
        archivePath: file.archivePath,
        error: LOG_ARCHIVE_FILE_SIZE_SKIP_REASON,
      });
      continue;
    }
    if (copiedTotalBytes + sourceSize > LOG_ARCHIVE_MAX_TOTAL_BYTES) {
      skippedFiles.push({
        absolutePath: file.absolutePath,
        archivePath: file.archivePath,
        error: LOG_ARCHIVE_TOTAL_SIZE_SKIP_REASON,
      });
      continue;
    }

    const sourceReadable = await access(file.absolutePath, constants.R_OK)
      .then(() => true)
      .catch((error: unknown) => {
        skippedFiles.push({
          absolutePath: file.absolutePath,
          archivePath: file.archivePath,
          error: formatErrorMessage(error),
        });
        return false;
      });
    if (!sourceReadable) {
      continue;
    }

    let sourceHandle: FileHandle | undefined;
    try {
      sourceHandle = await open(file.absolutePath, "r");
      const openedStats = await sourceHandle.stat({ bigint: true });
      const openedPathStats = await lstat(file.absolutePath, { bigint: true }).catch(() => null);
      const expectedIdentity = file.identity ?? createLogArchiveFileIdentity(sourceStats);
      const openedIdentity = createLogArchiveFileIdentity(openedStats);
      const replaced =
        !openedStats.isFile() ||
        !openedPathStats?.isFile() ||
        openedPathStats.isSymbolicLink() ||
        !isSameLogArchiveFileIdentity(expectedIdentity, openedIdentity) ||
        !isSameLogArchiveFileIdentity(
          expectedIdentity,
          createLogArchiveFileIdentity(openedPathStats),
        );
      if (replaced) {
        skippedFiles.push({
          absolutePath: file.absolutePath,
          archivePath: file.archivePath,
          error: "文件在导出期间被替换，已从日志包中跳过",
        });
        continue;
      }
      if (file.rootDir && !(await isPathParentWithinRoot(file.absolutePath, file.rootDir))) {
        skippedFiles.push({
          absolutePath: file.absolutePath,
          archivePath: file.archivePath,
          error: "父目录在导出期间被替换，已从日志包中跳过",
        });
        continue;
      }
      // 这里改为“采样识别编码 + 流式脱敏”，避免全量 readFile 带来的大文件内存峰值。
      // 同时显式支持 UTF-16 文本（含 BOM/无 BOM 常见形态）。数据库、转储和未知二进制不能脱敏，
      // 不再原样复制进对外分享的日志包。
      const sourceSample = await readFileSampleFromHandle(sourceHandle);
      const textEncodingInfo = detectTextFileEncoding(sourceSample);
      if (!textEncodingInfo) {
        skippedFiles.push({
          absolutePath: file.absolutePath,
          archivePath: file.archivePath,
          error: NON_TEXT_LOG_ARCHIVE_SKIP_REASON,
        });
        continue;
      }
      await ensureTrackedDirectory(dirname(destinationPath), outputPath, cleanup?.createdDirs);
      const remainingTotalBytes = LOG_ARCHIVE_MAX_TOTAL_BYTES - copiedTotalBytes;
      const limitKind =
        remainingTotalBytes >= LOG_ARCHIVE_MAX_FILE_BYTES ? ("file" as const) : ("total" as const);
      const { bytesWritten } = await sanitizeTextLogFileHandleToDestination(
        sourceHandle,
        destinationPath,
        textEncodingInfo,
        sanitizeSensitiveLogChunk,
        {
          maxOutputBytes: Math.min(LOG_ARCHIVE_MAX_FILE_BYTES, remainingTotalBytes),
          limitKind,
        },
      );
      cleanup?.createdFiles.push(destinationPath);
      copiedFileCount += 1;
      copiedTotalBytes += bytesWritten;
    } catch (error) {
      if (error instanceof LogArchiveBudgetExceededError) {
        skippedFiles.push({
          absolutePath: file.absolutePath,
          archivePath: file.archivePath,
          error:
            error.limitKind === "file"
              ? LOG_ARCHIVE_FILE_SIZE_SKIP_REASON
              : LOG_ARCHIVE_TOTAL_SIZE_SKIP_REASON,
        });
        continue;
      }
      if (error instanceof LogArchiveDecodeError) {
        skippedFiles.push({
          absolutePath: file.absolutePath,
          archivePath: file.archivePath,
          error: LOG_ARCHIVE_DECODE_SKIP_REASON,
        });
        continue;
      }
      const sourceStatsAfterFailure = await stat(file.absolutePath).catch(() => null);
      const sourceReadableAfterFailure = sourceStatsAfterFailure?.isFile()
        ? await access(file.absolutePath, constants.R_OK)
            .then(() => true)
            .catch(() => false)
        : false;
      // telemetry/agent 日志文件可能在“扫描完待导出列表”之后被后台轮转、删除或改权限，
      // 软链目标也可能在这段窗口里失效。复制失败后再核一次源文件可读性；
      // 如果源头已经不可读，就把它当成坏文件跳过，避免单个 ENOENT/EACCES 让导出整体失败。
      if (!sourceReadableAfterFailure) {
        skippedFiles.push({
          absolutePath: file.absolutePath,
          archivePath: file.archivePath,
          error: formatErrorMessage(error),
        });
        continue;
      }
      throw error;
    } finally {
      await sourceHandle?.close().catch(() => {});
    }
  }

  return skippedFiles;
}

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
  let info;
  try {
    info = await lstat(path);
  } catch (error) {
    throw new Error(`无法读取目录 ${path}: ${formatErrorMessage(error)}`);
  }
  if (!info.isDirectory() || info.isSymbolicLink()) {
    throw new Error(`目录不是普通目录或为符号链接: ${path}`);
  }
}

async function createTrackedDirectory(path: string, createdDirs?: Set<string>): Promise<void> {
  try {
    await mkdir(path);
    createdDirs?.add(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
  }
  await assertRealDirectory(path);
}

function normalizePathForComparison(path: string): string {
  const resolved = resolve(path);
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}

function isPathSameOrWithin(rootDir: string, targetPath: string): boolean {
  const root = normalizePathForComparison(rootDir);
  const target = normalizePathForComparison(targetPath);
  const relativePath = relative(root, target);
  return (
    relativePath.length === 0 ||
    (relativePath !== ".." && !relativePath.startsWith(`..${sep}`) && !isAbsolute(relativePath))
  );
}

async function resolveOutputValidationAnchor(outputPath: string): Promise<string> {
  const resolvedOutput = resolve(outputPath);
  const candidates = [
    ...new Set([getDataBaseDir(), homedir(), tmpdir()].map((dir) => resolve(dir))),
  ];
  let anchor = "";
  for (const candidate of candidates) {
    if (!isPathSameOrWithin(candidate, resolvedOutput)) continue;
    const info = await lstatIfExists(candidate);
    if (!info) continue;
    if (!info.isDirectory() || info.isSymbolicLink()) return candidate;
    if (anchor.length === 0 || candidate.length > anchor.length) {
      anchor = candidate;
    }
  }
  if (anchor.length > 0) return anchor;

  return parse(resolvedOutput).root;
}

async function ensureTrackedOutputRoot(
  outputPath: string,
  createdDirs: Set<string>,
): Promise<void> {
  const resolvedOutput = resolve(outputPath);
  const anchor = await resolveOutputValidationAnchor(resolvedOutput);
  const relativePath = relative(anchor, resolvedOutput);
  const directories = [anchor];
  let current = anchor;
  for (const segment of relativePath.split(/[\\/]/u).filter(Boolean)) {
    current = join(current, segment);
    directories.push(current);
  }
  for (const directory of directories) {
    const info = await lstatIfExists(directory);
    if (!info) {
      await createTrackedDirectory(directory, createdDirs);
      continue;
    }
    if (!info.isDirectory() || info.isSymbolicLink()) {
      throw new Error(`日志导出输出目录不是普通目录或为符号链接: ${directory}`);
    }
  }
}

async function cleanupEmptyTrackedDirectories(createdDirs: Iterable<string>): Promise<void> {
  const directories = [...createdDirs].sort((left, right) => right.length - left.length);
  for (const directory of directories) {
    try {
      await rmdir(directory);
    } catch (error) {
      // 并发导出可能已经复用或移除该目录，绝不能为清理空目录而删除他人的输出。
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== "ENOENT" && code !== "ENOTEMPTY" && code !== "EEXIST") {
        logger.warn("[export-logs] 回收空目录失败", {
          directory,
          error: formatErrorMessage(error),
        });
      }
    }
  }
}

async function ensureTrackedDirectory(
  targetDir: string,
  baseDir: string,
  createdDirs?: Set<string>,
): Promise<void> {
  const relativePath = relative(baseDir, targetDir);
  if (relativePath === ".." || relativePath.startsWith(`..${sep}`) || isAbsolute(relativePath)) {
    throw new Error(`日志导出目标目录不在输出根内: ${targetDir}`);
  }
  if (relativePath.length === 0) return;

  let current = baseDir;
  for (const segment of relativePath.split(/[\\/]/u).filter(Boolean)) {
    current = join(current, segment);
    const info = await lstatIfExists(current);
    if (!info) {
      await createTrackedDirectory(current, createdDirs);
      continue;
    }
    if (!info.isDirectory() || info.isSymbolicLink()) {
      throw new Error(`日志导出目录包含非目录或符号链接组件: ${current}`);
    }
  }
}

async function writeExclusiveTextFile(
  destinationPath: string,
  content: string,
  createdFiles: string[],
): Promise<boolean> {
  let handle: FileHandle | undefined;
  try {
    handle = await open(destinationPath, "wx");
    createdFiles.push(destinationPath);
    await handle.writeFile(content, "utf8");
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") return false;
    throw error;
  } finally {
    await handle?.close().catch(() => {});
  }
}

async function isPathParentWithinRoot(absolutePath: string, rootDir: string): Promise<boolean> {
  const parentReal = await realpath(dirname(absolutePath)).catch(() => null);
  if (!parentReal) return false;
  const normalize = (value: string) => (process.platform === "win32" ? value.toLowerCase() : value);
  const parent = normalize(parentReal);
  const root = normalize(rootDir);
  return parent === root || parent.startsWith(root.endsWith(sep) ? root : `${root}${sep}`);
}

function logSkippedLogArchiveFiles(skippedFiles: LogArchiveSkippedFileEntry[]): void {
  if (skippedFiles.length === 0) {
    return;
  }

  logger.warn("[export-logs] 检测到不可读或非文本文件，已在导出时自动跳过", {
    skippedCount: skippedFiles.length,
    skippedFiles: skippedFiles.slice(0, 10),
  });
}

export async function writeLogArchiveZip(
  outputPath: string,
  artifacts: LogArchiveArtifacts,
  options: WriteLogArchiveZipOptions = {},
): Promise<void> {
  const stageRootDir = options.stageRootDir ?? getDefaultExportLogStageDir();
  const createdStageDirs = new Set<string>();
  try {
    await ensureTrackedOutputRoot(stageRootDir, createdStageDirs);
    const stagingDir = await mkdtemp(join(stageRootDir, "stage-"));
    try {
      // yazl.addFile 内部会再次对源路径执行 fs.stat/createReadStream。
      // 对于软链目标或正在被轮转的 telemetry 文件，这一步仍然可能异步抛错并触发未监听的 error 事件。
      // 这里先把可读文件稳定复制到临时目录，再从临时目录压缩，保证 zip 阶段只面对我们自己控制的常规文件。
      await writeLogArchiveDirectory(stagingDir, artifacts);

      const zipFile = new ZipFile();
      const stageFiles = await collectLogArchiveFiles(stagingDir);
      const outputHandle = await open(outputPath, "wx");
      try {
        const outputStream = outputHandle.createWriteStream({ autoClose: true });
        zipFile.once("error", (error) => {
          outputStream.destroy(error instanceof Error ? error : new Error(String(error)));
        });
        for (const file of stageFiles) {
          zipFile.addFile(file.absolutePath, file.archivePath);
        }
        const writePromise = pipeline(zipFile.outputStream, outputStream);
        zipFile.end();
        await writePromise;
      } catch (error) {
        await outputHandle.close().catch(() => {});
        await rm(outputPath, { force: true }).catch(() => {});
        throw error;
      }
    } finally {
      await rm(stagingDir, { recursive: true, force: true }).catch(() => {});
    }
  } finally {
    await cleanupEmptyTrackedDirectories(createdStageDirs);
  }
}

export async function writeLogArchiveDirectory(
  outputPath: string,
  artifacts: LogArchiveArtifacts,
): Promise<void> {
  const cleanup = {
    createdFiles: [] as string[],
    createdDirs: new Set<string>(),
  };
  try {
    await ensureTrackedOutputRoot(outputPath, cleanup.createdDirs);
    const skippedFiles = await copyLogArchiveFilesToDirectory(outputPath, artifacts.files, cleanup);
    logSkippedLogArchiveFiles(skippedFiles);
    const aboutPath = join(outputPath, "about.txt");
    await writeExclusiveTextFile(aboutPath, artifacts.aboutContent, cleanup.createdFiles);
  } catch (error) {
    // 只撤销本次创建的文件与目录，传入已存在输出目录时保留调用方原有内容。
    for (const createdFile of cleanup.createdFiles) {
      await rm(createdFile, { force: true }).catch(() => {});
    }
    await cleanupEmptyTrackedDirectories(cleanup.createdDirs);
    throw error;
  }
}

/**
 * 手动导出日志。
 *
 * 先让用户确认日志包的内容范围，再收集、脱敏并打包；用户取消时不产生任何文件，
 * 返回 `cancelled: true` 而不是错误。规则见 export-logs.spec.md。
 */
export async function exportLogs(
  dependencies: ExportLogsDependencies = {},
): Promise<{ success: boolean; path?: string; error?: string; cancelled?: boolean }> {
  try {
    const confirmExport =
      dependencies.confirmExport ??
      (() =>
        confirmExportLogs({
          locale: dependencies.locale ?? "zh-CN",
          parentWindow: dependencies.parentWindow,
        }));
    // 必须在创建输出目录之前确认，取消后才不会留下空目录。
    if (!(await confirmExport())) {
      logger.info("[export-logs] 用户在确认框取消了导出");
      return { success: false, cancelled: true };
    }

    const now = dependencies.now ?? (() => new Date());
    const getSourceDir = dependencies.getTCodeDataDir ?? getTCodeDataDir;
    const buildArtifacts = dependencies.createLogArchiveArtifacts ?? createLogArchiveArtifacts;
    const writeZip = dependencies.writeLogArchiveZip ?? writeLogArchiveZip;
    const writeDirectory = dependencies.writeLogArchiveDirectory ?? writeLogArchiveDirectory;
    const showItemInFolder =
      dependencies.showItemInFolder ??
      (async (path: string) => {
        const { shell } = await import("electron");
        shell.showItemInFolder(path);
      });
    const getStageRootDir = dependencies.getExportLogStageDir ?? getDefaultExportLogStageDir;
    const getOutputRootDir = dependencies.getExportLogDir ?? getDefaultExportLogDir;

    const sourceDir = getSourceDir();
    const timestamp = formatTimestamp(now());
    const exportBaseName = `tcode-logs-${timestamp}`;
    const outputRootDir = getOutputRootDir();
    const createdOutputRootDirs = new Set<string>();
    let outputDir: string | undefined;
    let keepOutputDir = false;
    try {
      await ensureTrackedOutputRoot(outputRootDir, createdOutputRootDirs);
      outputDir = await mkdtemp(join(outputRootDir, `${exportBaseName}-`));
      const zipPath = join(outputDir, `${exportBaseName}.zip`);
      const directoryPath = join(outputDir, exportBaseName);

      logger.info("[export-logs] 开始打包日志", {
        source: sourceDir,
        zipDest: zipPath,
        directoryDest: directoryPath,
      });
      const artifacts = await buildArtifacts(sourceDir, { now });

      try {
        await writeZip(zipPath, artifacts, { stageRootDir: getStageRootDir() });
        await showItemInFolder(zipPath);
        keepOutputDir = true;

        logger.info("[export-logs] 日志导出完成", {
          path: zipPath,
          format: "zip",
        });
        return { success: true, path: zipPath };
      } catch (zipError) {
        const zipErrorMessage = zipError instanceof Error ? zipError.message : String(zipError);

        // Windows 的压缩能力不再依赖 PowerShell/.NET，但归档写入仍可能被杀软、磁盘策略等外部因素打断。
        // 这里回退为目录导出，保证用户至少能稳定拿到原始日志，而不是直接报错。
        logger.warn("[export-logs] zip 导出失败，回退到目录导出", {
          error: zipErrorMessage,
          zipPath,
          fallbackPath: directoryPath,
        });
        await rm(zipPath, { force: true }).catch(() => {});

        try {
          await writeDirectory(directoryPath, artifacts);
        } catch (directoryError) {
          const directoryErrorMessage =
            directoryError instanceof Error ? directoryError.message : String(directoryError);
          throw new Error(
            `zip 导出失败：${zipErrorMessage}；目录导出失败：${directoryErrorMessage}`,
          );
        }

        await showItemInFolder(directoryPath);
        keepOutputDir = true;
        logger.info("[export-logs] 日志导出完成", {
          path: directoryPath,
          format: "directory",
        });
        return { success: true, path: directoryPath };
      }
    } finally {
      if (!keepOutputDir) {
        // 只回收本次创建且为空的目录，避免失败后残留空输出根，也不触碰已有用户内容。
        if (outputDir) createdOutputRootDirs.add(outputDir);
        await cleanupEmptyTrackedDirectories(createdOutputRootDirs);
      }
    }
  } catch (err) {
    const message = formatErrorMessage(err);
    logger.error("[export-logs] 日志导出失败", { error: message });
    return { success: false, error: message };
  }
}
