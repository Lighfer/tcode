import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { after, before, test } from "node:test";
import {
  adaptWindowsHelper,
  HELPER_BRAND_ANCHORS,
  OWN_WINDOW_GUARD_SOURCE,
} from "./adapt-windows-helper.mjs";
import { extractComputerUseSource } from "./source-archive.mjs";

const run = promisify(execFile);

let originalHelper;
let adapted;
let testRoot;

/** 取锚点所在整行，用于核对品牌替换只发生在目标行。 */
function lineOf(source, anchor) {
  const index = source.indexOf(anchor);
  assert.ok(index >= 0, `锚点缺失：${anchor}`);
  const start = source.lastIndexOf("\n", index) + 1;
  const endIndex = source.indexOf("\n", index);
  return source.slice(start, endIndex < 0 ? source.length : endIndex);
}

/** 从适配后的 helper 里取出真实的身份比较函数，守卫测试不自己重写比较规则。 */
function functionSource(source, name) {
  const match = new RegExp(`function ${name}\\([^)]*\\) \\{[\\s\\S]*?\\n\\}\\n`, "u").exec(source);
  assert.ok(match, `适配后的 helper 缺少函数 ${name}`);
  return match[0];
}

function loadGuard(execPath) {
  class BrokerError extends Error {
    constructor(code, message, details) {
      super(message);
      this.code = code;
      this.details = details;
    }
  }
  const permissionDenied = (message, details) =>
    new BrokerError("permission_denied", message, details);
  const factory = new Function(
    "permissionDenied",
    "process",
    `${functionSource(adapted.source, "windowsIdentityKey")}${functionSource(adapted.source, "windowsIdentitiesEqual")}${OWN_WINDOW_GUARD_SOURCE}\nreturn tcodeAssertNotOwnApplication;`,
  );
  return factory(permissionDenied, { execPath });
}

before(async () => {
  const parent = resolve(".agent-runtime/tests/computer-use");
  await mkdir(parent, { recursive: true });
  testRoot = await mkdtemp(join(parent, "helper-adaptation-"));
  const sourceRoot = await extractComputerUseSource(join(testRoot, "inputs"));
  originalHelper = await readFile(
    join(sourceRoot, "computer-use-extracted/tools/cua-helper/dist/windows-helper.js"),
    "utf8",
  );
  adapted = adaptWindowsHelper(originalHelper);
});

// 解包目录与适配后的模块都由本文件创建，测试结束时清理。
after(async () => {
  await rm(testRoot, { recursive: true, force: true });
});

test("目标绑定入口拦截 TCode 自己的窗口", () => {
  const targetOfStart = adapted.source.indexOf("function targetOf(app, proven) {");
  assert.ok(targetOfStart > 0);
  const targetOfHead = adapted.source.slice(targetOfStart, targetOfStart + 120);
  assert.ok(targetOfHead.includes("tcodeAssertNotOwnApplication(app);"), targetOfHead);
  assert.equal(adapted.source.split("function tcodeAssertNotOwnApplication(").length - 1, 1);
});

test("守卫按可执行文件识别自己的窗口，其他应用与缺失信息不受影响", () => {
  const guard = loadGuard("C:\\Program Files\\TCode\\TCode.exe");

  assert.throws(
    () => guard({ pid: 321, bundle_id: "c:/program files/tcode/TCODE.EXE" }),
    (error) =>
      error.code === "permission_denied" &&
      error.details.reason === "own_window_blocked" &&
      error.details.action_sent === false &&
      error.details.pid === 321 &&
      error.message.includes("TCode 自己的窗口"),
  );

  assert.doesNotThrow(() => guard({ pid: 322, bundle_id: "C:\\Windows\\System32\\notepad.exe" }));
  assert.doesNotThrow(() => guard({ pid: 323, bundle_id: undefined }));
  assert.doesNotThrow(() => guard(undefined));
});

test("用户和模型可见的提示文案改为 TCode，协议标识不动", () => {
  for (const anchor of HELPER_BRAND_ANCHORS) {
    const line = lineOf(adapted.source, anchor.replaceAll("ZCode", "TCode"));
    assert.ok(!line.includes("ZCode"), `仍有 ZCode：${line.slice(0, 120)}`);
    assert.ok(line.includes("TCode"), `缺少 TCode：${line.slice(0, 120)}`);
  }
  assert.ok(adapted.source.includes('var HELPER_DISPLAY_NAME = "TCode Computer Use";'));
  // 与原版进程间协议相关的标识必须保持原样，避免与同包运行时的约定失配。
  assert.ok(adapted.source.includes('var HELPER_APP_NAME = "ZCode Computer Use.app";'));
});

test("访问报告的授权主体名称与说明文字使用 TCode，协议标识保持上游名称", () => {
  // 授权主体名称：Windows 的权限说明用它拼出“xxx 在 Windows 上无需系统授权”。
  assert.ok(
    adapted.source.includes('case "zcode_helper":\n      return "TCode Computer Use.app";') ||
      adapted.source.includes('case "zcode_helper":\r\n      return "TCode Computer Use.app";'),
    "授权主体显示名没有改为 TCode",
  );
  assert.ok(
    adapted.source.includes(
      '"Authorization status belongs to TCode Computer Use.app. This report is read-only; request missing grants through the trusted TCode host UI."',
    ),
    "访问报告的说明文字没有改为 TCode",
  );
  assert.ok(
    adapted.source.includes(
      '"Authorization status belongs to TCode.app. This report is read-only; request missing grants through the trusted TCode host UI."',
    ),
    "访问报告的另一分支说明文字没有改为 TCode",
  );
  // 种类标识与协议标识是与原生模块、运行时的约定，必须保持原样。
  assert.ok(adapted.source.includes('authorizationSubjectKind(brokerInfo) === "zcode_helper"'));
  assert.ok(adapted.source.includes('var HELPER_BUNDLE_ID = "dev.zcode.cua-helper";'));
});

test("适配后的 helper 通过语法检查并登记全部适配项", async () => {
  const file = join(testRoot, "adapted-helper.mjs");
  await writeFile(file, adapted.source);
  const { stderr } = await run(process.execPath, ["--check", file]);
  assert.equal(stderr, "");
  assert.ok(adapted.adaptations.some((item) => item.includes("TCode 自己的窗口")));
  assert.ok(adapted.adaptations.some((item) => item.includes("产品名改为 TCode")));
});

test("来源哈希不符时拒绝适配", () => {
  assert.throws(() => adaptWindowsHelper(`${originalHelper}\n// 被改动`), /来源哈希不符/u);
});
