import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after, before } from "node:test";
import { buildExportLogsConfirmOptions } from "./exportLogsConfirm.js";

type ExportLogsFn = typeof import("./exportLogs.js").exportLogs;

let tempRoot = "";
let exportLogs: ExportLogsFn;

before(async () => {
  // exportLogs 依赖的日志模块在加载时就会读写数据目录；
  // 必须先把数据目录指到临时目录，再动态加载，避免测试碰到真实的 ~/.tcode。
  tempRoot = await mkdtemp(join(tmpdir(), "tcode-export-logs-confirm-"));
  process.env.TCODE_DATA_BASE_DIR = join(tempRoot, "data");
  ({ exportLogs } = await import("./exportLogs.js"));
});

after(async () => {
  await rm(tempRoot, { recursive: true, force: true });
});

test("中文确认框写明包内含对话原文，并默认选中继续导出、Esc 取消", () => {
  const options = buildExportLogsConfirmOptions("zh-CN");

  assert.deepEqual(options.buttons, ["取消", "继续导出"]);
  assert.equal(options.defaultId, 1);
  assert.equal(options.cancelId, 0);
  assert.equal(options.message, "导出的日志包含对话内容");
  assert.match(options.detail ?? "", /完整模型请求与回复原文/);
  assert.match(options.detail ?? "", /你发送的消息和系统提示词/);
  assert.match(options.detail ?? "", /数据库、崩溃转储等非文本文件不会包含/);
  assert.match(options.detail ?? "", /凭据字段已替换为占位符，但对话文本不会被改写/);
  assert.match(options.detail ?? "", /自行检查/);
});

test("英文确认框与中文按钮顺序一致，同样说明包内含对话原文", () => {
  const options = buildExportLogsConfirmOptions("en-US");

  assert.deepEqual(options.buttons, ["Cancel", "Export"]);
  assert.equal(options.defaultId, 1);
  assert.equal(options.cancelId, 0);
  assert.match(options.detail ?? "", /full model requests and responses/);
  assert.match(options.detail ?? "", /system prompts/);
  assert.match(
    options.detail ?? "",
    /Non-text files such as databases and crash dumps are excluded/,
  );
  assert.match(options.detail ?? "", /conversation text is not rewritten/);
});

test("用户取消时不收集文件、不创建输出目录，并返回 cancelled", async () => {
  const outputRoot = join(tempRoot, "cancelled-output");
  const calls: string[] = [];

  const result = await exportLogs({
    confirmExport: async () => false,
    getExportLogDir: () => outputRoot,
    createLogArchiveArtifacts: async () => {
      calls.push("artifacts");
      return { files: [], aboutContent: "" };
    },
    writeLogArchiveZip: async () => {
      calls.push("zip");
    },
    showItemInFolder: async () => {
      calls.push("show");
    },
  });

  assert.deepEqual(result, { success: false, cancelled: true });
  assert.deepEqual(calls, [], "取消后不应进入收集、打包或打开目录");
  assert.equal(existsSync(outputRoot), false, "取消后不应留下任何输出目录");
});

test("用户确认后正常导出并打开所在目录", async () => {
  const outputRoot = join(tempRoot, "confirmed-output");
  const calls: string[] = [];
  let shownPath = "";

  const result = await exportLogs({
    confirmExport: async () => true,
    getExportLogDir: () => outputRoot,
    getExportLogStageDir: () => join(tempRoot, "stage"),
    createLogArchiveArtifacts: async () => {
      calls.push("artifacts");
      return { files: [], aboutContent: "about" };
    },
    writeLogArchiveZip: async (outputPath) => {
      calls.push("zip");
      await writeFile(outputPath, "zip");
    },
    showItemInFolder: async (path) => {
      calls.push("show");
      shownPath = path;
    },
  });

  assert.equal(result.success, true);
  assert.equal(result.cancelled, undefined);
  assert.ok(result.path?.endsWith(".zip"), `应返回 zip 路径，实际 ${result.path}`);
  assert.deepEqual(calls, ["artifacts", "zip", "show"]);
  assert.equal(shownPath, result.path);
});

test("确认步骤本身失败时按导出失败返回，并带上原始错误信息", async () => {
  const result = await exportLogs({
    confirmExport: async () => {
      throw new Error("原生对话框创建失败：窗口已销毁");
    },
    getExportLogDir: () => join(tempRoot, "never-created"),
  });

  assert.equal(result.success, false);
  assert.equal(result.cancelled, undefined);
  assert.match(result.error ?? "", /原生对话框创建失败：窗口已销毁/);
});
