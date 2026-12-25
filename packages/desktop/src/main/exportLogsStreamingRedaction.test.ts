import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rename,
  rm,
  rmdir,
  symlink,
  unlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable, Writable } from "node:stream";
import { pipeline } from "node:stream/promises";
import test, { after, before } from "node:test";

type ExportLogsModule = typeof import("./exportLogs.js");

let tempRoot = "";
let exportLogsModule: ExportLogsModule;
let previousDataBaseDir: string | undefined;
let emptyLegacyRoot = "";

before(async () => {
  tempRoot = await mkdtemp(join(tmpdir(), "tcode-export-logs-redaction-"));
  previousDataBaseDir = process.env.TCODE_DATA_BASE_DIR;
  process.env.TCODE_DATA_BASE_DIR = join(tempRoot, "data");
  emptyLegacyRoot = join(tempRoot, "legacy-empty");
  await mkdir(emptyLegacyRoot, { recursive: true });
  exportLogsModule = await import("./exportLogs.js");
});

after(async () => {
  if (previousDataBaseDir === undefined) delete process.env.TCODE_DATA_BASE_DIR;
  else process.env.TCODE_DATA_BASE_DIR = previousDataBaseDir;
  await rm(tempRoot, { recursive: true, force: true });
});

async function runSanitizerTransform(chunks: readonly string[]): Promise<string> {
  const outputs: Buffer[] = [];
  await pipeline(
    Readable.from(chunks.map((chunk) => Buffer.from(chunk, "utf8"))),
    exportLogsModule.createSensitiveContentSanitizerTransform("utf-8"),
    new Writable({
      write(chunk, _encoding, callback) {
        outputs.push(Buffer.from(chunk));
        callback();
      },
    }),
  );
  return Buffer.concat(outputs).toString("utf8");
}

const UTF8_NO_BOM = {
  encoding: "utf-8" as const,
  bomLength: 0,
  bomBytes: Buffer.alloc(0),
};
const PEM_BODY_LINE_1 = "MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQC7fakeLine1AAA";
const PEM_BODY_LINE_2 = "MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQC7fakeLine2AAA";
const PEM_INDENTED_BODY_LINE = "MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQC7fakeBody0AAA";

test("流式分块跨私钥块边界时整块脱敏，不把密钥正文写进输出", async () => {
  const output = await runSanitizerTransform([
    "before\r\n-----BEGIN RSA PRIVATE KEY-----\r\n",
    "MIIEfakePART1",
    "\r\nMIIEfakePART2\r\n-----END RSA PRIVATE KEY-----\r\nafter\r\npassword=secret\r\n",
  ]);

  assert.match(output, /before\r\n/);
  assert.match(output, /\*\*\*REDACTED\*\*\*/);
  assert.match(output, /after\r\n/);
  assert.match(output, /password=\*\*\*REDACTED\*\*\*\r\n/);
  assert.doesNotMatch(output, /MIIEfakePART1|MIIEfakePART2/);
  assert.doesNotMatch(output, /BEGIN RSA PRIVATE KEY|END RSA PRIVATE KEY/);
  assert.doesNotMatch(output, /secret/);
});

test("缺少 END 的私钥只删到本行末尾，分块处理也保留后续日志并继续脱敏", async () => {
  const output = await runSanitizerTransform([
    "line1\n",
    "-----BEGIN RSA PRIVATE KEY----- FAKE_SECRET_HEADER\n",
    "next-line\n",
    "password=secret\n",
  ]);

  assert.match(output, /line1\n/);
  assert.match(output, /\*\*\*REDACTED\*\*\*/);
  assert.match(output, /next-line\n/);
  assert.match(output, /password=\*\*\*REDACTED\*\*\*\n/);
  assert.doesNotMatch(output, /BEGIN RSA PRIVATE KEY|FAKE_SECRET_HEADER/);
  assert.doesNotMatch(output, /secret/);
});

test("EOF 仍缺少 END 的多行私钥正文整段替换，后续普通日志保留", async () => {
  const output = await runSanitizerTransform([
    "before\n",
    "-----BEGIN PRIVATE KEY-----\n",
    "MIIEfakeLINE1\n",
    "MIIEfakeLINE2\n",
    "[2026-12-25 00:00:00.000] [info] next-line\n",
    "password=secret\n",
  ]);

  assert.match(output, /before\n/);
  assert.match(output, /\*\*\*REDACTED\*\*\*/);
  assert.match(output, /\[2026-12-25 00:00:00\.000\] \[info\] next-line\n/);
  assert.match(output, /password=\*\*\*REDACTED\*\*\*\n/);
  assert.doesNotMatch(output, /MIIEfakeLINE1|MIIEfakeLINE2|BEGIN PRIVATE KEY|END PRIVATE KEY/);
});

test("EOF 未闭合的加密私钥跨空行正文整段脱敏，后续普通日志保留", async () => {
  const output = await runSanitizerTransform([
    "before\n",
    "-----BEGIN ENCRYPTED PRIVATE KEY-----\n",
    "Proc-Type: 4,ENCRYPTED\n",
    "DEK-Info: AES-128-CBC,1234567890ABCDEF\n",
    "\n",
    `${PEM_BODY_LINE_1}\n`,
    `${PEM_BODY_LINE_2}\n`,
    "[2026-12-25 00:00:00.000] [info] next-line\n",
    "password=secret\n",
  ]);

  assert.match(output, /before\n/);
  assert.match(output, /\*\*\*REDACTED\*\*\*/);
  assert.match(output, /\[2026-12-25 00:00:00\.000\] \[info\] next-line\n/);
  assert.match(output, /password=\*\*\*REDACTED\*\*\*\n/);
  assert.doesNotMatch(
    output,
    new RegExp(
      `Proc-Type|DEK-Info|${PEM_BODY_LINE_1}|${PEM_BODY_LINE_2}|BEGIN ENCRYPTED PRIVATE KEY|END ENCRYPTED PRIVATE KEY`,
    ),
  );
});

test("EOF 未闭合私钥在空行后遇到普通键值日志时停止消费并保留日志", async () => {
  const output = await runSanitizerTransform([
    "before\n",
    "-----BEGIN PRIVATE KEY-----\n",
    "MIIEfakeLINE1\n",
    "\n",
    "level: info\n",
    "timestamp: 2026-12-25T00:00:00.000Z\n",
    "password=secret\n",
  ]);

  assert.match(output, /before\n/);
  assert.match(output, /\*\*\*REDACTED\*\*\*/);
  assert.match(output, /level: info\n/);
  assert.match(output, /timestamp: 2026-12-25T00:00:00\.000Z\n/);
  assert.match(output, /password=\*\*\*REDACTED\*\*\*\n/);
  assert.doesNotMatch(output, /MIIEfakeLINE1|BEGIN PRIVATE KEY|END PRIVATE KEY/);
});

test("EOF 未闭合私钥在空行后遇到纯字母数字日志时停止消费并保留日志", async () => {
  const output = await runSanitizerTransform([
    "before\n",
    "-----BEGIN PRIVATE KEY-----\n",
    "MIIEfakeLINE1\n",
    "\n",
    "level\n",
    "password=secret\n",
  ]);

  assert.match(output, /before\n/);
  assert.match(output, /\*\*\*REDACTED\*\*\*/);
  assert.match(output, /\nlevel\n/);
  assert.match(output, /password=\*\*\*REDACTED\*\*\*\n/);
  assert.doesNotMatch(output, /MIIEfakeLINE1|BEGIN PRIVATE KEY|END PRIVATE KEY/);
});

test("EOF 未闭合私钥遇到未知 PEM 头时仍继续消费正文并保留后续日志", async () => {
  const output = await runSanitizerTransform([
    "before\n",
    "-----BEGIN ENCRYPTED PRIVATE KEY-----\n",
    "X-Custom-Header: opaque-secret\n",
    "\n",
    `${PEM_BODY_LINE_1}\n`,
    "[2026-12-25 00:00:00.000] [info] after-unknown-header\n",
  ]);

  assert.match(output, /before\n/);
  assert.match(output, /\*\*\*REDACTED\*\*\*/);
  assert.match(output, /\[2026-12-25 00:00:00\.000\] \[info\] after-unknown-header\n/);
  assert.doesNotMatch(
    output,
    new RegExp(`X-Custom-Header|opaque-secret|${PEM_BODY_LINE_1}|BEGIN ENCRYPTED PRIVATE KEY`),
  );
});

test("带头字段的私钥在正文首行截断也不能留下部分内容", async () => {
  const output = await runSanitizerTransform([
    "before\n-----BEGIN ENCRYPTED PRIVATE KEY-----\nProc-Type: 4,ENCRYPTED\n\n",
    "MIIEfakePartial",
  ]);
  assert.equal(output, "before\n***REDACTED***");
});

test("EOF 未闭合私钥在空行后遇到标准长度单一字符类 Base64 正文时仍脱敏", async () => {
  const singleClassBodyLine = "A".repeat(64);
  const output = await runSanitizerTransform([
    "before\n",
    "-----BEGIN ENCRYPTED PRIVATE KEY-----\n",
    "Proc-Type: 4,ENCRYPTED\n",
    "\n",
    `${singleClassBodyLine}\n`,
    "[2026-12-25 00:00:00.000] [info] after-single-class-body\n",
  ]);

  assert.match(output, /before\n/);
  assert.match(output, /\*\*\*REDACTED\*\*\*/);
  assert.match(output, /after-single-class-body\n/);
  assert.doesNotMatch(output, new RegExp(singleClassBodyLine));
});

test("EOF 未闭合加密私钥在含空白空行后仍消费缩进正文", async () => {
  const output = await runSanitizerTransform([
    "before\n",
    "-----BEGIN ENCRYPTED PRIVATE KEY-----\n",
    "Proc-Type: 4,ENCRYPTED\n",
    " \t \n",
    `  ${PEM_INDENTED_BODY_LINE}\n`,
    "[2026-12-25 00:00:00.000] [info] after-indented-body\n",
  ]);

  assert.match(output, /before\n/);
  assert.match(output, /\*\*\*REDACTED\*\*\*/);
  assert.match(output, /after-indented-body\n/);
  assert.doesNotMatch(
    output,
    new RegExp(`Proc-Type|${PEM_INDENTED_BODY_LINE}|BEGIN ENCRYPTED PRIVATE KEY`),
  );
});

test("文件末尾无换行的完整私钥块仍整块脱敏，不残留 END 标记", async () => {
  const output = await runSanitizerTransform([
    "before\n",
    "-----BEGIN PRIVATE KEY-----\n",
    "MIIEfakeLINE1\n",
    "-----END PRIVATE KEY-----",
  ]);

  assert.match(output, /before\n/);
  assert.match(output, /\*\*\*REDACTED\*\*\*/);
  assert.doesNotMatch(output, /MIIEfakeLINE1|BEGIN PRIVATE KEY|END PRIVATE KEY/);
});

test("写入目录时真实文件经过共享脱敏规则，完整私钥块不会残留", async () => {
  const sourcePath = join(tempRoot, "source-private-key.log");
  const outputDir = join(tempRoot, "redacted-directory");
  await writeFile(
    sourcePath,
    [
      "before",
      "-----BEGIN RSA PRIVATE KEY-----",
      "MIIEfakeFILEBODY",
      "-----END RSA PRIVATE KEY-----",
      "Authorization: Bearer top-secret-token",
      "",
    ].join("\n"),
    "utf8",
  );

  await exportLogsModule.writeLogArchiveDirectory(outputDir, {
    files: [{ absolutePath: sourcePath, archivePath: "logs/source-private-key.log" }],
    aboutContent: "about",
  });

  const output = await readFile(join(outputDir, "logs", "source-private-key.log"), "utf8");
  assert.match(output, /before/);
  assert.match(output, /\*\*\*REDACTED\*\*\*/);
  assert.match(output, /Authorization: Bearer \*\*\*REDACTED\*\*\*/);
  assert.doesNotMatch(output, /MIIEfakeFILEBODY|BEGIN RSA PRIVATE KEY|END RSA PRIVATE KEY/);
  assert.doesNotMatch(output, /top-secret-token/);
});

test("真实文件里未闭合的私钥在文件末尾被完整脱敏，不留下正文行", async () => {
  const sourcePath = join(tempRoot, "unclosed-private-key.log");
  const outputDir = join(tempRoot, "unclosed-private-key-output");
  await writeFile(
    sourcePath,
    [
      "before",
      "-----BEGIN PRIVATE KEY-----",
      "MIIEfakeREALFILEBODY1",
      "MIIEfakeREALFILEBODY2",
      "[2026-12-25 00:00:00.000] [info] after-unclosed-block",
      "",
    ].join("\n"),
    "utf8",
  );

  await exportLogsModule.writeLogArchiveDirectory(outputDir, {
    files: [{ absolutePath: sourcePath, archivePath: "logs/unclosed-private-key.log" }],
    aboutContent: "about",
  });

  const output = await readFile(join(outputDir, "logs", "unclosed-private-key.log"), "utf8");
  assert.match(output, /\*\*\*REDACTED\*\*\*/);
  assert.match(output, /after-unclosed-block/);
  assert.doesNotMatch(
    output,
    /MIIEfakeREALFILEBODY1|MIIEfakeREALFILEBODY2|BEGIN PRIVATE KEY|END PRIVATE KEY/,
  );
});

test("手动导出同样脱敏普通日志行内的敏感赋值，并保留计数键", async () => {
  const sourcePath = join(tempRoot, "inline-assignment.log");
  const outputDir = join(tempRoot, "inline-assignment-output");
  await writeFile(
    sourcePath,
    [
      "[2026-12-01 19:38:37.000] [info] login password=hunter2 ok",
      "[2026-12-01 19:38:37.000] [info] retry api_key=sk-live-123 ok",
      "[2026-12-01 19:38:37.000] [info] max_completion_tokens=32000",
      "",
    ].join("\n"),
    "utf8",
  );

  await exportLogsModule.writeLogArchiveDirectory(outputDir, {
    files: [{ absolutePath: sourcePath, archivePath: "logs/inline-assignment.log" }],
    aboutContent: "about",
  });

  const output = await readFile(join(outputDir, "logs", "inline-assignment.log"), "utf8");
  assert.match(output, /login password=\*\*\*REDACTED\*\*\* ok/);
  assert.match(output, /retry api_key=\*\*\*REDACTED\*\*\* ok/);
  assert.match(output, /max_completion_tokens=32000/);
  assert.doesNotMatch(output, /hunter2|sk-live-123/);
});

test("非文本二进制文件不会原样复制进日志包", async () => {
  const binaryPath = join(tempRoot, "tasks-index.sqlite");
  const invalidUtf8Path = join(tempRoot, "crash-dump.bin");
  const textPath = join(tempRoot, "keep.log");
  const outputDir = join(tempRoot, "binary-skip-output");
  await writeFile(
    binaryPath,
    Buffer.from([
      0x53, 0x51, 0x4c, 0x69, 0x74, 0x65, 0x00, 0x70, 0x61, 0x73, 0x73, 0x77, 0x6f, 0x72, 0x64,
    ]),
  );
  await writeFile(invalidUtf8Path, Buffer.from([0x4d, 0x44, 0x4d, 0x50, 0xff, 0xfe, 0x00]));
  await writeFile(textPath, "line kept\n", "utf8");

  await exportLogsModule.writeLogArchiveDirectory(outputDir, {
    files: [
      { absolutePath: binaryPath, archivePath: "tasks-index.sqlite" },
      { absolutePath: invalidUtf8Path, archivePath: "crash/crash-dump.bin" },
      { absolutePath: textPath, archivePath: "logs/keep.log" },
    ],
    aboutContent: "about",
  });

  assert.equal(existsSync(join(outputDir, "tasks-index.sqlite")), false);
  assert.equal(existsSync(join(outputDir, "crash", "crash-dump.bin")), false);
  assert.equal(await readFile(join(outputDir, "logs", "keep.log"), "utf8"), "line kept\n");
});

test("脱敏抛错时中止写入并删除目标文件，不留下原文或半成品", async () => {
  const sourcePath = join(tempRoot, "throw-source.log");
  const destinationPath = join(tempRoot, "throw-destination.log");
  await writeFile(
    sourcePath,
    `${Array.from({ length: 10_000 }, (_, index) => `line-${index}=value`).join("\n")}\n`,
    "utf8",
  );
  let calls = 0;

  await assert.rejects(
    () =>
      exportLogsModule.sanitizeTextLogFileToDestination(
        sourcePath,
        destinationPath,
        UTF8_NO_BOM,
        () => {
          calls += 1;
          if (calls >= 2) throw new Error("模拟脱敏抛出异常");
          return "第一批脱敏输出\n";
        },
      ),
    /模拟脱敏抛出异常/,
  );

  assert.ok(calls >= 2, "应在流式处理中触发脱敏抛错");
  assert.equal(existsSync(destinationPath), false, "失败后目标文件必须被清理，不能留下原文");
  const source = await readFile(sourcePath, "utf8");
  assert.match(source, /line-0=value/, "源日志文件不应被修改");
});

test("编码检测与写入同一路径成功时保留 BOM 并完成脱敏", async () => {
  const sourcePath = join(tempRoot, "utf8-bom-source.log");
  const destinationPath = join(tempRoot, "utf8-bom-destination.log");
  const bom = Buffer.from([0xef, 0xbb, 0xbf]);
  await writeFile(sourcePath, Buffer.concat([bom, Buffer.from("password=secret\n", "utf8")]));

  await exportLogsModule.sanitizeTextLogFileToDestination(sourcePath, destinationPath, {
    encoding: "utf-8",
    bomLength: bom.length,
    bomBytes: bom,
  });

  const output = await readFile(destinationPath);
  assert.deepEqual(output.subarray(0, bom.length), bom);
  assert.equal(output.subarray(bom.length).toString("utf8"), "password=***REDACTED***\n");
});

test("采样合法但后续字节非法时 fatal 解码失败，跳过该文件且不留下半成品", async () => {
  const sourcePath = join(tempRoot, "late-invalid-utf8.log");
  const outputDir = join(tempRoot, "late-invalid-output");
  const validPrefix = Buffer.alloc(70 * 1024, 0x61);
  await writeFile(sourcePath, Buffer.concat([validPrefix, Buffer.from([0xff, 0xfe])]));

  await exportLogsModule.writeLogArchiveDirectory(outputDir, {
    files: [{ absolutePath: sourcePath, archivePath: "logs/late-invalid-utf8.log" }],
    aboutContent: "about",
  });

  assert.equal(existsSync(join(outputDir, "logs", "late-invalid-utf8.log")), false);
});

test("日志收集跳过符号链接/重解析点，不把目录外文件带入日志包", async (t) => {
  const sourceDir = join(tempRoot, "symlink-source");
  const outsideDir = join(tempRoot, "symlink-outside");
  await mkdir(sourceDir, { recursive: true });
  await mkdir(outsideDir, { recursive: true });
  await writeFile(join(sourceDir, "inside.log"), "inside\n", "utf8");
  await writeFile(join(outsideDir, "secret.log"), "outside secret\n", "utf8");
  try {
    await symlink(
      outsideDir,
      join(sourceDir, "linked-dir"),
      process.platform === "win32" ? "junction" : "dir",
    );
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "EPERM" || code === "EACCES" || code === "EINVAL") {
      t.skip(`当前环境无法创建目录链接（${code}）`);
      return;
    }
    throw error;
  }

  const collected = await exportLogsModule.collectLogArchiveFiles(sourceDir);
  assert.deepEqual(
    collected.map((entry) => entry.archivePath),
    ["inside.log"],
  );

  const outputDir = join(tempRoot, "symlink-output");
  await exportLogsModule.writeLogArchiveDirectory(outputDir, {
    files: [
      ...collected,
      {
        absolutePath: join(sourceDir, "linked-dir"),
        archivePath: "logs/linked-dir",
      },
    ],
    aboutContent: "about",
  });
  assert.equal(await readFile(join(outputDir, "inside.log"), "utf8"), "inside\n");
  assert.equal(existsSync(join(outputDir, "logs", "linked-dir")), false);
  assert.equal(existsSync(join(outputDir, "logs", "secret.log")), false);
});

test("导出日志遵守单文件 8 MiB 与总量 32 MiB 上限", async () => {
  const sourceDir = join(tempRoot, "budget-source");
  await mkdir(sourceDir, { recursive: true });
  const eightMiB = 8 * 1024 * 1024;
  const files: Array<{ absolutePath: string; archivePath: string }> = [];
  for (let index = 0; index < 4; index += 1) {
    const path = join(sourceDir, `part-${index}.log`);
    await writeFile(path, "a".repeat(eightMiB), "utf8");
    files.push({ absolutePath: path, archivePath: `logs/part-${index}.log` });
  }
  const tinyPath = join(sourceDir, "over-total.log");
  await writeFile(tinyPath, "b", "utf8");
  files.push({ absolutePath: tinyPath, archivePath: "logs/over-total.log" });
  const tooLargePath = join(sourceDir, "too-large.log");
  await writeFile(tooLargePath, "c".repeat(eightMiB + 1), "utf8");
  files.push({ absolutePath: tooLargePath, archivePath: "logs/too-large.log" });

  const outputDir = join(tempRoot, "budget-output");
  await exportLogsModule.writeLogArchiveDirectory(outputDir, {
    files,
    aboutContent: "about",
  });
  for (let index = 0; index < 4; index += 1) {
    assert.equal(existsSync(join(outputDir, "logs", `part-${index}.log`)), true);
  }
  assert.equal(existsSync(join(outputDir, "logs", "over-total.log")), false);
  assert.equal(existsSync(join(outputDir, "logs", "too-large.log")), false);
});

test("日志导出使用统一数据根，并拒绝被替换为链接的固定根及白名单子目录", async (t) => {
  const sourceDir = join(tempRoot, "fixed-root-source");
  await mkdir(sourceDir, { recursive: true });
  await writeFile(join(sourceDir, "inside.log"), "inside\n", "utf8");

  const dataRoot = join(tempRoot, "data", ".tcode");
  const cliRoot = join(dataRoot, "cli");
  await mkdir(cliRoot, { recursive: true });
  await writeFile(join(cliRoot, "config.json"), '{"source":"custom-data-root"}', "utf8");
  const defaultArtifacts = await exportLogsModule.createLogArchiveArtifacts(sourceDir, {
    lookbackDays: 0,
    legacyTcodeDataRootDir: emptyLegacyRoot,
  });
  assert.equal(
    defaultArtifacts.files.some((file) => file.archivePath === ".tcode/cli/config.json"),
    true,
    "CLI 配置应从 TCODE_DATA_BASE_DIR 指向的统一业务数据根收集",
  );
  assert.equal(
    defaultArtifacts.files.some((file) => file.archivePath.startsWith(".tcode/cli/log/")),
    false,
  );

  const outside = join(tempRoot, "fixed-root-outside");
  const outsideCli = join(outside, "cli");
  await mkdir(join(outsideCli, "memory-diagnostics"), { recursive: true });
  await mkdir(join(outside, "computer-use", "run"), { recursive: true });
  await writeFile(join(outsideCli, "config.json"), '{"secret":"outside-cli"}', "utf8");
  await writeFile(join(outsideCli, "memory-diagnostics", "leak.log"), "outside-memory", "utf8");
  await writeFile(join(outside, "computer-use", "run", "leak.exit.log"), "outside-cua", "utf8");
  const linkedHome = join(tempRoot, "fixed-root-home");
  await mkdir(linkedHome, { recursive: true });
  const linkedRoot = join(linkedHome, ".tcode");
  try {
    await symlink(outside, linkedRoot, process.platform === "win32" ? "junction" : "dir");
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "EPERM" || code === "EACCES" || code === "EINVAL") {
      t.skip(`当前环境无法创建目录链接（${code}）`);
      return;
    }
    throw error;
  }
  const linkedArtifacts = await exportLogsModule.createLogArchiveArtifacts(sourceDir, {
    lookbackDays: 0,
    tcodeDataRootDir: linkedRoot,
    legacyTcodeDataRootDir: emptyLegacyRoot,
  });
  assert.deepEqual(
    linkedArtifacts.files.map((file) => file.archivePath),
    ["inside.log"],
    "固定根为链接时不得把目录外配置、诊断日志或 CUA 日志带入日志包",
  );

  const realRoot = join(tempRoot, "fixed-root-real");
  const realCli = join(realRoot, "cli");
  await mkdir(realCli, { recursive: true });
  await writeFile(join(realCli, "config.json"), '{"source":"real-root"}', "utf8");
  const linkedDiagnostics = join(realCli, "memory-diagnostics");
  try {
    await symlink(
      join(outsideCli, "memory-diagnostics"),
      linkedDiagnostics,
      process.platform === "win32" ? "junction" : "dir",
    );
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "EPERM" || code === "EACCES" || code === "EINVAL") {
      t.skip(`当前环境无法创建目录链接（${code}）`);
      return;
    }
    throw error;
  }
  const internalLinkArtifacts = await exportLogsModule.createLogArchiveArtifacts(sourceDir, {
    lookbackDays: 0,
    tcodeDataRootDir: realRoot,
    legacyTcodeDataRootDir: emptyLegacyRoot,
  });
  assert.equal(
    internalLinkArtifacts.files.some((file) => file.archivePath === ".tcode/cli/config.json"),
    true,
  );
  assert.equal(
    internalLinkArtifacts.files.some((file) =>
      file.archivePath.startsWith(".tcode/cli/memory-diagnostics/"),
    ),
    false,
    "白名单子目录为链接时不得读取目录外文件",
  );
});

test("写日志目录中途失败时清理本次创建的输出目录，不留下部分文件", async () => {
  const sourceDir = join(tempRoot, "partial-cleanup-source");
  await mkdir(sourceDir, { recursive: true });
  const firstPath = join(sourceDir, "first.log");
  const secondPath = join(sourceDir, "second.log");
  await writeFile(firstPath, "first\n", "utf8");
  await writeFile(secondPath, "second\n", "utf8");
  const outputDir = join(tempRoot, "partial-cleanup-output");

  await assert.rejects(
    exportLogsModule.writeLogArchiveDirectory(outputDir, {
      files: [
        { absolutePath: firstPath, archivePath: "nested/first.log" },
        { absolutePath: secondPath, archivePath: "nested/first.log/child.log" },
      ],
      aboutContent: "about",
    }),
  );
  assert.equal(existsSync(outputDir), false, "复制第二个文件失败时不得留下已复制的部分目录和文件");
  assert.equal(existsSync(join(outputDir, "nested")), false);
});

test("自定义数据根时同时收集 HOME 下 CLI 实际写入的日志、配置与内存诊断", async () => {
  const sourceDir = join(tempRoot, "legacy-cli-source");
  await mkdir(sourceDir, { recursive: true });
  const legacyRoot = join(tempRoot, "legacy-home", ".tcode");
  const legacyCli = join(legacyRoot, "cli");
  await mkdir(join(legacyCli, "log"), { recursive: true });
  await mkdir(join(legacyCli, "memory-diagnostics"), { recursive: true });
  await mkdir(join(legacyRoot, "computer-use", "run"), { recursive: true });
  await writeFile(join(legacyCli, "config.json"), '{"source":"home-cli"}', "utf8");
  await writeFile(join(legacyCli, "log", "tcode-2026-12-25.jsonl"), '{"level":"info"}\n', "utf8");
  await writeFile(
    join(legacyCli, "memory-diagnostics", "memory-1-00000000-0000-0000-0000-000000000000.jsonl"),
    '{"pid":1}\n',
    "utf8",
  );
  await writeFile(
    join(legacyRoot, "computer-use", "run", "broker-test.exit.log"),
    "legacy helper diagnostic\n",
    "utf8",
  );
  await writeFile(
    join(legacyRoot, "computer-use", "run", ".tokens"),
    "must-not-be-collected",
    "utf8",
  );
  const customRoot = join(tempRoot, "custom-empty-root");
  await mkdir(customRoot, { recursive: true });

  const artifacts = await exportLogsModule.createLogArchiveArtifacts(sourceDir, {
    lookbackDays: 0,
    tcodeDataRootDir: customRoot,
    legacyTcodeDataRootDir: legacyRoot,
  });
  const archivePaths = artifacts.files.map((file) => file.archivePath);
  assert.equal(archivePaths.includes(".tcode/cli-home/config.json"), true);
  assert.equal(archivePaths.includes(".tcode/cli-home/log/tcode-2026-12-25.jsonl"), true);
  assert.equal(
    archivePaths.includes(
      ".tcode/cli-home/memory-diagnostics/memory-1-00000000-0000-0000-0000-000000000000.jsonl",
    ),
    true,
  );
  assert.equal(
    archivePaths.includes(".tcode/computer-use-home/run/broker-test.exit.log"),
    true,
    "自定义数据根时仍需收集 HOME 下 CUA Helper 白名单诊断日志",
  );
  assert.equal(
    archivePaths.some((archivePath) => archivePath.endsWith("/.tokens")),
    false,
    "CUA Helper 运行目录中的凭据文件不得进入日志包",
  );
  assert.equal(
    archivePaths.some((archivePath) => archivePath.startsWith(".tcode/cli/")),
    false,
    "统一数据根中不存在的文件不应伪造",
  );
});

test("活跃日志在导出期间增长导致脱敏输出超限时按实际写出字节跳过并删除半成品", async () => {
  const sourceDir = join(tempRoot, "growing-budget-source");
  await mkdir(sourceDir, { recursive: true });
  const sourcePath = join(sourceDir, "growing.log");
  // 源文件 4 MiB 低于 8 MiB 预检上限，但 password 脱敏后膨胀超过 8 MiB。
  const line = "password=a\n";
  const lineCount = Math.floor((4 * 1024 * 1024) / Buffer.byteLength(line));
  await writeFile(sourcePath, line.repeat(lineCount), "utf8");
  const outputDir = join(tempRoot, "growing-budget-output");

  await exportLogsModule.writeLogArchiveDirectory(outputDir, {
    files: [{ absolutePath: sourcePath, archivePath: "logs/growing.log" }],
    aboutContent: "about",
  });

  assert.equal(existsSync(join(outputDir, "logs", "growing.log")), false);
  assert.equal(existsSync(join(outputDir, "about.txt")), true);
});

test("收集后在导出前被替换为同路径新文件时按收集身份跳过", async () => {
  const sourceDir = join(tempRoot, "identity-source");
  await mkdir(sourceDir, { recursive: true });
  await writeFile(join(sourceDir, "a.log"), "original\n", "utf8");
  const collected = await exportLogsModule.collectLogArchiveFiles(sourceDir);
  assert.deepEqual(
    collected.map((entry) => entry.archivePath),
    ["a.log"],
  );

  const movedDir = join(tempRoot, "identity-source-moved");
  await rename(sourceDir, movedDir);
  await mkdir(sourceDir, { recursive: true });
  await writeFile(join(sourceDir, "a.log"), "replaced content\n", "utf8");

  const outputDir = join(tempRoot, "identity-output");
  await exportLogsModule.writeLogArchiveDirectory(outputDir, {
    files: collected,
    aboutContent: "about",
  });
  assert.equal(existsSync(join(outputDir, "a.log")), false, "替换后的文件不得按旧清单导出");
});

test("传入已存在输出目录时失败只撤销本次创建的条目并保留原有文件", async () => {
  const sourceDir = join(tempRoot, "preexisting-output-source");
  await mkdir(sourceDir, { recursive: true });
  const firstPath = join(sourceDir, "first.log");
  const secondPath = join(sourceDir, "second.log");
  await writeFile(firstPath, "first\n", "utf8");
  await writeFile(secondPath, "second\n", "utf8");
  const outputDir = join(tempRoot, "preexisting-output");
  await mkdir(outputDir, { recursive: true });
  await writeFile(join(outputDir, "existing.txt"), "keep\n", "utf8");
  await writeFile(join(outputDir, "blocker"), "not a directory\n", "utf8");

  await assert.rejects(
    exportLogsModule.writeLogArchiveDirectory(outputDir, {
      files: [
        { absolutePath: firstPath, archivePath: "first.log" },
        { absolutePath: secondPath, archivePath: "blocker/child.log" },
      ],
      aboutContent: "about",
    }),
  );
  assert.equal(await readFile(join(outputDir, "existing.txt"), "utf8"), "keep\n");
  assert.equal(existsSync(join(outputDir, "first.log")), false);
  assert.equal(existsSync(join(outputDir, "about.txt")), false);
});

test("文件系统无 inode 时按大小与修改时间复核身份，身份信息不足或 inode 变化判为不同", () => {
  const withoutInode = { dev: 1n, ino: 0n, size: 10n, mtimeNs: 100n, birthtimeNs: 50n };
  assert.equal(
    exportLogsModule.isSameLogArchiveFileIdentity(withoutInode, { ...withoutInode }),
    true,
  );
  assert.equal(
    exportLogsModule.isSameLogArchiveFileIdentity(withoutInode, {
      ...withoutInode,
      size: 11n,
    }),
    false,
  );
  assert.equal(
    exportLogsModule.isSameLogArchiveFileIdentity(withoutInode, {
      ...withoutInode,
      mtimeNs: 101n,
    }),
    false,
  );
  assert.equal(
    exportLogsModule.isSameLogArchiveFileIdentity(withoutInode, {
      ...withoutInode,
      ino: 7n,
    }),
    false,
  );
  assert.equal(
    exportLogsModule.isSameLogArchiveFileIdentity({ dev: 1n, ino: 0n }, { dev: 1n, ino: 0n }),
    false,
  );
  assert.equal(
    exportLogsModule.isSameLogArchiveFileIdentity(
      { dev: 1n, ino: 7n, size: 10n, mtimeNs: 100n },
      { dev: 1n, ino: 8n, size: 10n, mtimeNs: 100n },
    ),
    false,
  );
});

async function removeDirectoryLink(path: string): Promise<void> {
  await unlink(path).catch(() => rmdir(path));
}

test("日志导出拒绝输出目录本身或子目录为链接，并回滚本次创建的文件", async (t) => {
  const sourceDir = join(tempRoot, "linked-output-source");
  await mkdir(sourceDir, { recursive: true });
  const firstPath = join(sourceDir, "first.log");
  const linkedChildSource = join(sourceDir, "linked-child.log");
  await writeFile(firstPath, "first\n", "utf8");
  await writeFile(linkedChildSource, "linked child\n", "utf8");

  const outsideRoot = join(tempRoot, "linked-output-outside");
  await mkdir(outsideRoot, { recursive: true });
  const linkedOutputPath = join(tempRoot, "linked-output-root");
  try {
    await symlink(outsideRoot, linkedOutputPath, process.platform === "win32" ? "junction" : "dir");
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "EPERM" || code === "EACCES" || code === "EINVAL") {
      t.skip(`当前环境无法创建目录链接（${code}）`);
      return;
    }
    throw error;
  }
  try {
    await assert.rejects(
      exportLogsModule.writeLogArchiveDirectory(linkedOutputPath, {
        files: [{ absolutePath: firstPath, archivePath: "first.log" }],
        aboutContent: "about",
      }),
      /输出目录/u,
    );
    assert.equal(existsSync(join(outsideRoot, "first.log")), false);
  } finally {
    await removeDirectoryLink(linkedOutputPath).catch(() => {});
  }

  const realOutput = join(tempRoot, "preexisting-linked-child-output");
  await mkdir(realOutput, { recursive: true });
  await writeFile(join(realOutput, "keep.txt"), "keep\n", "utf8");
  const linkedChildPath = join(realOutput, "linked");
  try {
    await symlink(outsideRoot, linkedChildPath, process.platform === "win32" ? "junction" : "dir");
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "EPERM" || code === "EACCES" || code === "EINVAL") {
      t.skip(`当前环境无法创建目录链接（${code}）`);
      return;
    }
    throw error;
  }
  try {
    await assert.rejects(
      exportLogsModule.writeLogArchiveDirectory(realOutput, {
        files: [
          { absolutePath: firstPath, archivePath: "first.log" },
          { absolutePath: linkedChildSource, archivePath: "linked/leak.log" },
        ],
        aboutContent: "about",
      }),
      /符号链接/u,
    );
    assert.equal(existsSync(join(outsideRoot, "leak.log")), false);
    assert.equal(await readFile(join(realOutput, "keep.txt"), "utf8"), "keep\n");
    assert.equal(existsSync(join(realOutput, "first.log")), false);
  } finally {
    await removeDirectoryLink(linkedChildPath).catch(() => {});
  }
});

test("手动导出日志拒绝被替换为链接的输出根目录且不写入链接目标", async (t) => {
  const outsideRoot = join(tempRoot, "export-root-outside");
  await mkdir(outsideRoot, { recursive: true });
  const linkedRoot = join(tempRoot, "export-root-link");
  try {
    await symlink(outsideRoot, linkedRoot, process.platform === "win32" ? "junction" : "dir");
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "EPERM" || code === "EACCES" || code === "EINVAL") {
      t.skip(`当前环境无法创建目录链接（${code}）`);
      return;
    }
    throw error;
  }
  try {
    const result = await exportLogsModule.exportLogs({
      confirmExport: async () => true,
      now: () => new Date(2026, 0, 2, 3, 4, 5),
      getTCodeDataDir: () => join(tempRoot, "data"),
      getExportLogStageDir: () => join(tempRoot, "export-root-stage"),
      getExportLogDir: () => linkedRoot,
      createLogArchiveArtifacts: async () => ({ files: [], aboutContent: "about" }),
      writeLogArchiveZip: async () => {
        throw new Error("不应向链接输出根写入 zip");
      },
      writeLogArchiveDirectory: async () => {
        throw new Error("不应向链接输出根写入目录");
      },
      showItemInFolder: () => {},
    });
    assert.equal(result.success, false);
    assert.match(result.error ?? "", /不是普通目录或为符号链接/u);
    assert.deepEqual(await readdir(outsideRoot), []);
  } finally {
    await removeDirectoryLink(linkedRoot).catch(() => {});
  }
});

test("zip 暂存根拒绝符号链接，普通文件导出后清理新建暂存根", async (t) => {
  const sourcePath = join(tempRoot, "zip-ordinary-source.log");
  const zipOutputDir = join(tempRoot, "zip-ordinary-output");
  const zipPath = join(zipOutputDir, "ordinary.zip");
  const newStageRoot = join(tempRoot, "zip-ordinary-stage");
  await mkdir(zipOutputDir, { recursive: true });
  await writeFile(sourcePath, "ordinary content\n", "utf8");

  await exportLogsModule.writeLogArchiveZip(
    zipPath,
    {
      files: [{ absolutePath: sourcePath, archivePath: "logs/ordinary.log" }],
      aboutContent: "about",
    },
    { stageRootDir: newStageRoot },
  );

  assert.ok((await readFile(zipPath)).byteLength > 0, "普通日志应生成非空 zip");
  assert.equal(existsSync(newStageRoot), false, "本次新建的空暂存根应在完成后清理");

  const outsideRoot = join(tempRoot, "zip-stage-outside");
  const linkedStageRoot = join(tempRoot, "zip-stage-link");
  const linkedZipPath = join(zipOutputDir, "linked-stage.zip");
  await mkdir(outsideRoot, { recursive: true });
  try {
    await symlink(outsideRoot, linkedStageRoot, process.platform === "win32" ? "junction" : "dir");
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "EPERM" || code === "EACCES" || code === "EINVAL") {
      t.skip(`当前环境无法创建目录链接（${code}）`);
      return;
    }
    throw error;
  }
  try {
    await assert.rejects(
      exportLogsModule.writeLogArchiveZip(
        linkedZipPath,
        {
          files: [{ absolutePath: sourcePath, archivePath: "logs/ordinary.log" }],
          aboutContent: "about",
        },
        { stageRootDir: linkedStageRoot },
      ),
      /不是普通目录或为符号链接/u,
    );
    assert.equal(existsSync(linkedZipPath), false);
    assert.deepEqual(await readdir(outsideRoot), []);
  } finally {
    await removeDirectoryLink(linkedStageRoot).catch(() => {});
  }
});

test("zip 暂存失败时回收新建暂存根，已有暂存根保持为空且保留", async () => {
  const sourceDir = join(tempRoot, "zip-failure-source");
  const firstPath = join(sourceDir, "first.log");
  const secondPath = join(sourceDir, "second.log");
  const zipOutputDir = join(tempRoot, "zip-failure-output");
  await mkdir(sourceDir, { recursive: true });
  await mkdir(zipOutputDir, { recursive: true });
  await writeFile(firstPath, "first\n", "utf8");
  await writeFile(secondPath, "second\n", "utf8");
  const artifacts = {
    files: [
      { absolutePath: firstPath, archivePath: "nested/first.log" },
      { absolutePath: secondPath, archivePath: "nested/first.log/child.log" },
    ],
    aboutContent: "about",
  };

  const newStageRoot = join(tempRoot, "zip-failure-new-stage");
  const failedZipPath = join(zipOutputDir, "failure-new-stage.zip");
  await assert.rejects(() =>
    exportLogsModule.writeLogArchiveZip(failedZipPath, artifacts, {
      stageRootDir: newStageRoot,
    }),
  );
  assert.equal(existsSync(newStageRoot), false);
  assert.equal(existsSync(failedZipPath), false);

  const existingStageRoot = join(tempRoot, "zip-failure-existing-stage");
  const existingZipPath = join(zipOutputDir, "failure-existing-stage.zip");
  await mkdir(existingStageRoot, { recursive: true });
  await assert.rejects(() =>
    exportLogsModule.writeLogArchiveZip(existingZipPath, artifacts, {
      stageRootDir: existingStageRoot,
    }),
  );
  assert.equal(existsSync(existingStageRoot), true);
  assert.deepEqual(await readdir(existingStageRoot), []);
  assert.equal(existsSync(existingZipPath), false);
});

test("手动导出失败时回收新建输出根，但保留已有输出根及用户文件", async () => {
  const newOutputRoot = join(tempRoot, "failed-new-export-root");
  const newResult = await exportLogsModule.exportLogs({
    confirmExport: async () => true,
    now: () => new Date(2026, 0, 2, 3, 4, 5),
    getTCodeDataDir: () => join(tempRoot, "data"),
    getExportLogDir: () => newOutputRoot,
    createLogArchiveArtifacts: async () => ({ files: [], aboutContent: "about" }),
    writeLogArchiveZip: async () => {
      throw new Error("模拟 zip 导出失败");
    },
    writeLogArchiveDirectory: async () => {
      throw new Error("模拟目录导出失败");
    },
    showItemInFolder: () => {},
  });

  assert.equal(newResult.success, false);
  assert.equal(existsSync(newOutputRoot), false, "新建输出根失败后不应保留空目录");

  const existingOutputRoot = join(tempRoot, "preserved-existing-export-root");
  await mkdir(existingOutputRoot, { recursive: true });
  await writeFile(join(existingOutputRoot, "keep.txt"), "keep\n", "utf8");
  const existingResult = await exportLogsModule.exportLogs({
    confirmExport: async () => true,
    now: () => new Date(2026, 0, 2, 3, 4, 5),
    getTCodeDataDir: () => join(tempRoot, "data"),
    getExportLogDir: () => existingOutputRoot,
    createLogArchiveArtifacts: async () => ({ files: [], aboutContent: "about" }),
    writeLogArchiveZip: async () => {
      throw new Error("模拟 zip 导出失败");
    },
    writeLogArchiveDirectory: async () => {
      throw new Error("模拟目录导出失败");
    },
    showItemInFolder: () => {},
  });

  assert.equal(existingResult.success, false);
  assert.equal(existsSync(existingOutputRoot), true);
  assert.deepEqual(await readdir(existingOutputRoot), ["keep.txt"]);
  assert.equal(await readFile(join(existingOutputRoot, "keep.txt"), "utf8"), "keep\n");
});

test("手动导出拒绝已存在输出根的祖先链接且不在链接目标写入", async (t) => {
  const outsideParent = join(tempRoot, "ancestor-link-outside-parent");
  const outsideExportRoot = join(outsideParent, "export-log");
  await mkdir(outsideExportRoot, { recursive: true });
  const linkedParent = join(tempRoot, "ancestor-link-parent");
  try {
    await symlink(outsideParent, linkedParent, process.platform === "win32" ? "junction" : "dir");
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "EPERM" || code === "EACCES" || code === "EINVAL") {
      t.skip(`当前环境无法创建目录链接（${code}）`);
      return;
    }
    throw error;
  }
  try {
    const result = await exportLogsModule.exportLogs({
      confirmExport: async () => true,
      now: () => new Date(2026, 0, 2, 3, 4, 5),
      getTCodeDataDir: () => join(tempRoot, "data"),
      getExportLogDir: () => join(linkedParent, "export-log"),
      createLogArchiveArtifacts: async () => ({ files: [], aboutContent: "about" }),
      writeLogArchiveZip: async () => {
        throw new Error("不应向祖先链接输出根写入 zip");
      },
      writeLogArchiveDirectory: async () => {
        throw new Error("不应向祖先链接输出根写入目录");
      },
      showItemInFolder: () => {},
    });
    assert.equal(result.success, false);
    assert.match(result.error ?? "", /不是普通目录或为符号链接/u);
    assert.deepEqual(await readdir(outsideExportRoot), []);
  } finally {
    await removeDirectoryLink(linkedParent).catch(() => {});
  }
});
