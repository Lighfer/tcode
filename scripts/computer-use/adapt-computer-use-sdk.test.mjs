import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { after, before, test } from "node:test";
import {
  adaptComputerUseSdk,
  FAILURE_CLASSIFIER_SOURCE,
  ORIGINAL_SDK_SHA256,
} from "./adapt-computer-use-sdk.mjs";
import { extractComputerUseSource } from "./source-archive.mjs";

const run = promisify(execFile);

let originalSdk;
let adapted;
let testRoot;

/** 与 SDK 内 textBlocks 同形：失败结果的文本块。 */
function failure(text) {
  return { isError: true, content: [{ type: "text", text }] };
}

/** 用与插入 SDK 完全相同的源码文本求值归类函数，测的就是随包的那段代码。 */
function loadClassifier() {
  const textBlocks = (result) =>
    (Array.isArray(result?.content) ? result.content : [])
      .filter((block) => block?.type === "text" && typeof block.text === "string")
      .map((block) => block.text);
  return new Function(
    "textBlocks",
    `${FAILURE_CLASSIFIER_SOURCE}\nreturn tcodeClassifyFailureCode;`,
  )(textBlocks);
}

before(async () => {
  const parent = resolve(".agent-runtime/tests/computer-use");
  await mkdir(parent, { recursive: true });
  testRoot = await mkdtemp(join(parent, "sdk-adaptation-"));
  const sourceRoot = await extractComputerUseSource(join(testRoot, "inputs"));
  originalSdk = await readFile(
    join(
      sourceRoot,
      "computer-use-extracted/packages/zcode-cua-plugin/scripts/computer-use-client.mjs",
    ),
    "utf8",
  );
  adapted = adaptComputerUseSdk(originalSdk);
});

// 解包目录与适配后的模块都由本文件创建，测试结束时清理。
after(async () => {
  await rm(testRoot, { recursive: true, force: true });
});

test("现行提示文案归类为文档约定的错误码", () => {
  const classify = loadClassifier();
  const cases = [
    [
      "capture_app: the target Windows app could not be resolved: no running window matched",
      undefined,
      "APP_NOT_FOUND",
    ],
    [
      "target app is not running, and no installed application matched the request",
      undefined,
      "APP_NOT_FOUND",
    ],
    [
      "press_key_to_app: target app (pid 4242) could not be brought to the foreground, so nothing was sent. action_sent=false.",
      undefined,
      "FOREGROUND_REQUIRED",
    ],
    [
      "click: target window 1 could not be atomically raised, focused, activated, and verified.",
      undefined,
      "FOREGROUND_REQUIRED",
    ],
    [
      "element index 9999 is out of range for the latest observation of this app (it has 28 elements). Call get_app_state again and re-pick the index. action_sent=false.",
      undefined,
      "STALE_STATE",
    ],
    [
      "Computer control was stopped (user request). Start a new session to continue.",
      undefined,
      "CONTROL_STOPPED",
    ],
    [
      'app_ref.name is ambiguous: "Notepad" matched 2 live windows. Call list_apps and retry with app_ref.pid.',
      undefined,
      "AMBIGUOUS_APP",
    ],
    ["Windows 元素已不属于当前窗口，请重新观察。", undefined, "ELEMENT_UNAVAILABLE"],
    [
      "电脑控制不能操作 TCode 自己的窗口（进程 123）。请改为操作其他应用。",
      undefined,
      "PERMISSION_DENIED",
    ],
    ["粘贴结果未能确认，操作可能已发送；请先观察，不要自动重试", "possibly_sent", "TIMEOUT"],
    // 以下文案取自真实客户端实测与随包 helper、运行时源码中的原句。
    [
      "capture_app: Windows UI Automation returned no tree for pid 999999 (the app has no visible top-level window, or it did not respond to the UIA request). Bind by app name instead of this pid: a packaged Windows app hands its window to ApplicationFrameHost shortly after launch, so a pid captured moments earlier can be left holding nothing. Call list_apps only if binding by name does not resolve.",
      undefined,
      "APP_NOT_FOUND",
    ],
    [
      "element_set_value: element (role MenuItem) is not settable; refuse set_value. action_sent=false. Use get_app_state to pick a settable element target (a text field, slider, or stepper).",
      undefined,
      "NOT_SETTABLE",
    ],
    [
      "element_select_text: element (role Button) is not selectable; refuse select_text. action_sent=false. Use get_app_state to pick a text/entry element target that supports text selection.",
      undefined,
      "NOT_SELECTABLE",
    ],
    [
      'perform_action refused: action "NoSuchAction" is not available on element [18]; allowed: ["AXSetValue"]. action_sent=false. Call get_app_state and pass one of the target element\'s `actions`.',
      undefined,
      "ACTION_UNAVAILABLE",
    ],
    [
      "key text contains unsupported key token 'nosuchkeyname'. action_sent=false.",
      undefined,
      "INVALID_ARGUMENT",
    ],
    [
      "click modifiers must be a '+'-separated chord of cmd/shift/opt/ctrl (got 'hyper'). action_sent=false.",
      undefined,
      "INVALID_ARGUMENT",
    ],
    [
      "click: raw foreground event for app_ref pid 4242 was refused because the live frontmost application is C:\\Windows\\System32\\notepad.exe. action_sent=false. Target an element instead so the action goes through accessibility on a background app, or retry once the intended window is in front.",
      undefined,
      "FOREGROUND_REQUIRED",
    ],
  ];
  for (const [text, dispatch, expected] of cases) {
    assert.equal(classify(failure(text), dispatch), expected, text);
  }
});

test("无法识别的失败不被猜测归类", () => {
  const classify = loadClassifier();
  assert.equal(classify(failure("something unexpected broke"), undefined), undefined);
  assert.equal(classify({ isError: true, content: [] }, undefined), undefined);
});

/** 从适配后的 SDK 里取出真实的错误类与重试集合，测的是随包源码本身。 */
function loadErrorClass(source) {
  const start = source.indexOf("const REOBSERVE_CODES = new Set([");
  const end = source.indexOf("function parseJsonRecord(");
  assert.ok(start >= 0 && end > start, "适配后的 SDK 缺少错误类定义");
  return new Function(`${source.slice(start, end)}\nreturn ComputerUseError;`)();
}

test("本地参数校验的抛出点全部改为 INVALID_ARGUMENT，且建议不重试", () => {
  // 原版 10 处本地校验（元素索引、坐标、目标类型、鼠标键、按键、滚动方向、文本类型）一律抛 INTERNAL。
  assert.equal(originalSdk.split('{ code: "INTERNAL" }').length - 1, 10);
  assert.equal(adapted.source.split('{ code: "INTERNAL" }').length - 1, 0);
  assert.equal(adapted.source.split('{ code: "INVALID_ARGUMENT" }').length - 1, 10);

  const ComputerUseError = loadErrorClass(adapted.source);
  const invalid = new ComputerUseError("scroll direction must be up, down, left or right", {
    code: "INVALID_ARGUMENT",
  });
  assert.equal(invalid.code, "INVALID_ARGUMENT");
  assert.equal(invalid.retry, "never");
  assert.equal(invalid.actionSent, false);
  // 真正的内部故障仍按原规则建议重试，不被一并改成不重试。
  assert.equal(new ComputerUseError("boom", { code: "INTERNAL" }).retry, "retry");
});

test("适配后的 SDK 保持原结构并通过语法检查", async () => {
  assert.equal(ORIGINAL_SDK_SHA256.length, 64);
  assert.ok(adapted.source.includes('Symbol.for("tcode.node-repl.computer-use-bridge")'));
  assert.ok(!adapted.source.includes('Symbol.for("zcode.node-repl.computer-use-bridge")'));
  assert.ok(adapted.source.includes("请从 TCode 桌面端或共享宿主会话使用电脑控制"));
  assert.ok(!adapted.source.includes("Use Computer Use from a ZCode desktop"));
  assert.equal(adapted.source.split("function tcodeClassifyFailureCode(").length - 1, 1);
  assert.ok(adapted.source.includes("target Windows app could not be resolved"));
  assert.match(adapted.source, /const NEVER_RETRY_CODES = new Set\(\[[^\]]*"FOREGROUND_REQUIRED"/u);
  assert.ok(adapted.source.includes('(tcodeClassifyFailureCode(result, dispatch) ?? "INTERNAL")'));
  assert.equal(adapted.adaptations.length, 7);
  assert.ok(adapted.adaptations.some((item) => item.includes("ZCode 4.2.0")));

  const file = join(testRoot, "adapted-client.mjs");
  await writeFile(file, adapted.source);
  const { stderr } = await run(process.execPath, ["--check", file]);
  assert.equal(stderr, "");
});

test("锚点缺失、重复或来源哈希不符时直接失败", () => {
  assert.throws(() => adaptComputerUseSdk(`${originalSdk}\n// 被改动`), /来源哈希不符/u);
});
