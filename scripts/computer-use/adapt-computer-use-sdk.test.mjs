import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { before, test } from "node:test";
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
  const base = resolve(".agent-runtime/tests/computer-use/sdk-adaptation");
  await mkdir(base, { recursive: true });
  testRoot = await mkdtemp(join(base, "run-"));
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

test("适配后的 SDK 保持原结构并通过语法检查", async () => {
  assert.equal(ORIGINAL_SDK_SHA256.length, 64);
  assert.ok(adapted.source.includes('Symbol.for("tcode.node-repl.computer-use-bridge")'));
  assert.ok(!adapted.source.includes('Symbol.for("zcode.node-repl.computer-use-bridge")'));
  assert.equal(adapted.source.split("function tcodeClassifyFailureCode(").length - 1, 1);
  assert.ok(adapted.source.includes("target Windows app could not be resolved"));
  assert.match(adapted.source, /const NEVER_RETRY_CODES = new Set\(\[[^\]]*"FOREGROUND_REQUIRED"/u);
  assert.ok(adapted.source.includes('(tcodeClassifyFailureCode(result, dispatch) ?? "INTERNAL")'));
  assert.equal(adapted.adaptations.length, 4);

  const file = join(testRoot, "adapted-client.mjs");
  await writeFile(file, adapted.source);
  const { stderr } = await run(process.execPath, ["--check", file]);
  assert.equal(stderr, "");
});

test("锚点缺失、重复或来源哈希不符时直接失败", () => {
  assert.throws(() => adaptComputerUseSdk(`${originalSdk}\n// 被改动`), /来源哈希不符/u);
});
