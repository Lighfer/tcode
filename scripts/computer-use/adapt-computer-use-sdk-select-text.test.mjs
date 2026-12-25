import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { after, before, test } from "node:test";
import { adaptComputerUseSdk } from "./adapt-computer-use-sdk.mjs";
import { extractComputerUseSource } from "./source-archive.mjs";

let testRoot;
let adaptedModulePath;

before(async () => {
  const parent = resolve(".agent-runtime/tests/computer-use");
  await mkdir(parent, { recursive: true });
  testRoot = await mkdtemp(join(parent, "sdk-select-text-"));
  const sourceRoot = await extractComputerUseSource(join(testRoot, "inputs"));
  const originalSdk = await readFile(
    join(
      sourceRoot,
      "computer-use-extracted/packages/zcode-cua-plugin/scripts/computer-use-client.mjs",
    ),
    "utf8",
  );
  // 行为测试直接加载适配后的 SDK，测的是随包源码而不是测试里的副本。
  adaptedModulePath = join(testRoot, "adapted-runtime.mjs");
  await writeFile(adaptedModulePath, adaptComputerUseSdk(originalSdk).source);
});

// 解包目录与适配后的模块都由本文件创建，测试结束时清理。
after(async () => {
  await rm(testRoot, { recursive: true, force: true });
});

const BRIDGE_SYMBOL = Symbol.for("tcode.node-repl.computer-use-bridge");
const EDIT_INDEX = 18;
const OLD_TEXT = "first line\r\nneedle here";
const NEW_TEXT = "a much longer first line\r\nneedle here";
const ONE_PIXEL_PNG = "iVBORw0KGgo=";

/**
 * 只含一个输入框的假记事本，按真实 helper 的口径响应：每次观察（含 delta 与未变化）都带完整元素表，
 * 输入框为空时元素不带 value；动作只记录请求并改写文字。所有请求按顺序记入 calls。
 * setValueResult(fake, args) 可替换 set_value 的结果：返回 undefined 时走默认的“改写文字并受理”，
 * 抛出异常时模拟桥接层故障；是否改写文字由替换函数自己决定，与真实场景里“未发出不改写、已发出可能改写”一致。
 */
function createFakeNotepad({ initialValue, snapshotMode = "full", pasteResult, setValueResult }) {
  const fake = { value: initialValue, calls: [], observations: 0 };
  const accepted = () => ({
    content: [{ type: "text", text: "ok" }],
    structuredContent: { action_sent: true, dispatch_status: "sent" },
  });
  const observe = (args) => {
    fake.observations += 1;
    const tree = `[${EDIT_INDEX}] textfield ${fake.value}`;
    const content = [{ type: "text", text: tree }];
    if (args.include_screenshot === true) {
      content.push({ type: "image", data: ONE_PIXEL_PNG, mimeType: "image/png" });
      content.push({
        type: "text",
        text: JSON.stringify({ image_ref: { frame_id: `frame-${fake.observations}` } }),
      });
    }
    return {
      content,
      structuredContent: {
        state_id: `s-${fake.observations}`,
        app: { pid: 4242, bundle_id: "C:\\Windows\\System32\\notepad.exe", name: "记事本" },
        window: { window_id: 1 },
        // 元素表按索引排布（位置即索引），SDK 按位置取元素；输入框之前用占位元素补齐。
        elements: [
          ...Array.from({ length: EDIT_INDEX }, (_, index) => ({
            index,
            role: "genericelement",
          })),
          {
            index: EDIT_INDEX,
            role: "textfield",
            editable: true,
            ...(fake.value === "" ? {} : { value: fake.value }),
          },
        ],
        text: tree,
        snapshot_mode: fake.observations === 1 ? "full" : snapshotMode,
      },
    };
  };
  fake.bridge = {
    assertAvailable() {},
    async call(methodName, args) {
      fake.calls.push({ methodName, args });
      switch (methodName) {
        case "get_app_state":
          return observe(args);
        case "set_value": {
          const replaced = setValueResult?.(fake, args);
          if (replaced) return replaced;
          fake.value = args.value;
          return accepted();
        }
        case "type":
          fake.value += args.text;
          return accepted();
        case "paste":
          fake.value += args.text;
          return pasteResult ?? accepted();
        case "key":
        case "left_click":
        case "select_text":
          return accepted();
        default:
          throw new Error(`假桥接没有实现 ${methodName}`);
      }
    },
  };
  /** 已发给 helper 的选区请求，每项是 [start, length]。 */
  fake.selectRequests = () =>
    fake.calls
      .filter((call) => call.methodName === "select_text")
      .map((call) => call.args.text_range);
  return fake;
}

/** 用适配后的 SDK 绑定假记事本，返回与真实调用一致的 app 对象。 */
async function bindFakeNotepad(options) {
  const fake = createFakeNotepad(options);
  const globals = { [BRIDGE_SYMBOL]: fake.bridge };
  const { setupComputerUseRuntime } = await import(pathToFileURL(adaptedModulePath).href);
  await setupComputerUseRuntime({ globals });
  const app = await globals.agent.computerUse.getApp({ pid: 4242 });
  return { app, fake };
}

test("内部绑定和静默观察不展示媒体，用户请求的截图携带同一帧的精简信息", async () => {
  const fake = createFakeNotepad({ initialValue: OLD_TEXT });
  const projected = [];
  const text = [];
  const globals = {
    [BRIDGE_SYMBOL]: fake.bridge,
    nodeRepl: {
      emitStructuredResult: (result) => projected.push(result),
      write: (value) => text.push(value),
    },
  };
  const { setupComputerUseRuntime } = await import(pathToFileURL(adaptedModulePath).href);
  await setupComputerUseRuntime({ globals });
  const app = await globals.agent.computerUse.getApp({ pid: 4242 });
  assert.deepEqual(projected[0].content, []);
  const bytes = await app.getScreenshot({ emit: false });
  assert.equal(Buffer.from(bytes).toString("base64"), ONE_PIXEL_PNG);
  await app.elements();
  assert.deepEqual(
    projected.map((view) => view.content),
    [[], [], []],
  );
  assert.deepEqual(text, []);

  const visible = await app.getAXStateAndScreenshot();
  const view = projected.at(-1);
  assert.equal(view.structuredContent.state_id, "s-4");
  assert.equal(view.structuredContent.element_count, EDIT_INDEX + 1);
  assert.equal(Object.hasOwn(view.structuredContent, "elements"), false);
  assert.equal(Object.hasOwn(view.structuredContent, "text"), false);
  assert.deepEqual(view.content, [
    { type: "image", data: ONE_PIXEL_PNG, mimeType: "image/png" },
    { type: "text", text: JSON.stringify({ image_ref: { frame_id: "frame-4" } }) },
    { type: "text", text: JSON.stringify(view.structuredContent) },
  ]);
  assert.deepEqual(text, [visible.state]);
});

test("平台方法解封只剔除配对的元数据副本，保留真实多文本结果", async () => {
  const structuredContent = { state_id: "s-1", element_count: 1 };
  const result = {
    content: [
      { type: "text", text: '[{"pid":4242}]' },
      { type: "text", text: JSON.stringify(structuredContent) },
    ],
    structuredContent,
  };
  const globals = { [BRIDGE_SYMBOL]: { call: async () => result } };
  const { setupComputerUseRuntime } = await import(pathToFileURL(adaptedModulePath).href);
  await setupComputerUseRuntime({ globals });
  const api = globals.agent.computerUse.computer;
  assert.deepEqual(await api.list_apps(), [{ pid: 4242 }]);
  result.content[1] = { type: "text", text: "additional observation" };
  assert.equal(await api.list_apps(), result);
});

test("按文字选择取最近一次观察的元素文本：绑定时为空的输入框写入并观察后可以选中", async () => {
  const { app, fake } = await bindFakeNotepad({ initialValue: "" });

  await app.setValue(EDIT_INDEX, NEW_TEXT);
  await app.getAXState({ emit: false });
  await app.selectText(EDIT_INDEX, "needle");

  // 原版只在绑定时缓存元素表，这里会因为“没有 value”失败。
  assert.deepEqual(fake.selectRequests(), [[26, 6]]);
});

test("绑定后文字被改写并观察，按文字选择取新文字，不再按旧文字算出区间", async () => {
  const { app, fake } = await bindFakeNotepad({ initialValue: OLD_TEXT });

  await app.setValue(EDIT_INDEX, NEW_TEXT);
  await app.getAXState({ emit: false });
  await app.selectText(EDIT_INDEX, "needle");

  // 原版按绑定时的旧文字算出 [12, 6]，选中无关位置却不报错。
  assert.deepEqual(fake.selectRequests(), [[26, 6]]);
});

for (const [name, act] of [
  ["setValue", (app) => app.setValue(EDIT_INDEX, NEW_TEXT)],
  ["typeText", (app) => app.typeText("abc")],
  ["paste", (app) => app.paste("abc")],
  ["pressKey", (app) => app.pressKey("Return")],
]) {
  test(`${name} 之后没有重新观察就按文字选择：以 STALE_STATE 拒绝，且不发出选择请求`, async () => {
    const { app, fake } = await bindFakeNotepad({ initialValue: OLD_TEXT });

    await act(app);
    await assert.rejects(app.selectText(EDIT_INDEX, "needle"), (error) => {
      assert.equal(error.code, "STALE_STATE");
      assert.equal(error.retry, "reobserve");
      assert.equal(error.actionSent, false);
      assert.equal(error.details.changedBy, name);
      assert.match(error.message, /getAXState\(\)/u);
      assert.match(error.message, /app\.elements\(\)/u);
      assert.match(error.message, /\{ start, length \}/u);
      return true;
    });
    assert.deepEqual(fake.selectRequests(), []);

    // 重新观察之后恢复，区间以观察到的文字为准。
    await app.getAXState({ emit: false });
    await app.selectText(EDIT_INDEX, "needle");
    assert.equal(fake.selectRequests().length, 1);
  });
}

test("结果无法确认的 paste 同样使文本过期，因为文字可能已经改写", async () => {
  const unconfirmed = {
    content: [{ type: "text", text: "paste result not confirmed" }],
    structuredContent: { action_sent: true, dispatch_status: "possibly_sent" },
  };
  const { app, fake } = await bindFakeNotepad({ initialValue: OLD_TEXT, pasteResult: unconfirmed });

  await assert.rejects(app.paste("abc"), (error) => error.code === "TIMEOUT");
  await assert.rejects(
    app.selectText(EDIT_INDEX, "needle"),
    (error) => error.code === "STALE_STATE",
  );
  assert.deepEqual(fake.selectRequests(), []);
});

/** helper 拒绝写入且确认没有发出请求：文字不会改变（与真实记事本对不可设置元素的拒绝一致）。 */
function notSentRejection() {
  return {
    isError: true,
    content: [
      {
        type: "text",
        text: "element_set_value: element (role MenuBar) is not settable; refuse set_value. action_sent=false.",
      },
    ],
    structuredContent: { action_sent: false, dispatch_status: "not_sent" },
  };
}

test("确认没有发出的写入失败不使文本过期，按文字选择照常使用上次观察的文字", async () => {
  const { app, fake } = await bindFakeNotepad({
    initialValue: OLD_TEXT,
    setValueResult: () => notSentRejection(),
  });

  await assert.rejects(app.setValue(EDIT_INDEX, NEW_TEXT), (error) => {
    assert.equal(error.code, "NOT_SETTABLE");
    assert.equal(error.actionSent, false);
    return true;
  });
  await app.selectText(EDIT_INDEX, "needle");

  // 被拒绝的写入没有改变文字，不应逼模型为此多观察一次；区间仍按绑定时观察到的文字 [12, 6] 算出。
  assert.deepEqual(fake.selectRequests(), [[12, 6]]);
});

test("已经因成功的写入登记过期后，确认没有发出的写入失败不会清除登记", async () => {
  let rejectNext = false;
  const { app, fake } = await bindFakeNotepad({
    initialValue: OLD_TEXT,
    setValueResult: () => (rejectNext ? notSentRejection() : undefined),
  });

  await app.setValue(EDIT_INDEX, NEW_TEXT);
  rejectNext = true;
  await assert.rejects(app.setValue(EDIT_INDEX, "other"), (error) => error.code === "NOT_SETTABLE");

  await assert.rejects(app.selectText(EDIT_INDEX, "needle"), (error) => {
    assert.equal(error.code, "STALE_STATE");
    assert.equal(error.details.changedBy, "setValue");
    return true;
  });
  assert.deepEqual(fake.selectRequests(), []);
});

test("已发出但失败的写入，以及桥接层抛出而无法判断是否发出的异常，仍使文本过期", async () => {
  const sentButFailed = (state, args) => {
    state.value = args.value;
    return {
      isError: true,
      content: [{ type: "text", text: "element_set_value failed after the value was dispatched" }],
      structuredContent: { action_sent: true, dispatch_status: "sent" },
    };
  };
  const bridgeCrash = () => {
    throw new Error("桥接层异常，无法判断请求是否发出");
  };

  for (const [name, setValueResult] of [
    ["已发出但失败", sentButFailed],
    ["桥接层异常", bridgeCrash],
  ]) {
    const { app, fake } = await bindFakeNotepad({ initialValue: OLD_TEXT, setValueResult });

    await assert.rejects(app.setValue(EDIT_INDEX, NEW_TEXT));
    await assert.rejects(
      app.selectText(EDIT_INDEX, "needle"),
      (error) => error.code === "STALE_STATE",
      name,
    );
    assert.deepEqual(fake.selectRequests(), [], name);
  }
});

test("每一种观察都会刷新元素表，delta 与未变化的观察同样携带完整元素表", async () => {
  const refreshers = [
    ["getAXState", (app) => app.getAXState({ emit: false })],
    ["getAXStateAndScreenshot", (app) => app.getAXStateAndScreenshot({ emit: false })],
    ["getScreenshot", (app) => app.getScreenshot()],
    ["elements()", (app) => app.elements()],
  ];
  for (const [name, refresh] of refreshers) {
    for (const snapshotMode of ["full", "delta", "no_change"]) {
      const { app, fake } = await bindFakeNotepad({ initialValue: "", snapshotMode });

      await app.setValue(EDIT_INDEX, NEW_TEXT);
      await refresh(app);
      await app.selectText(EDIT_INDEX, "needle");

      assert.deepEqual(fake.selectRequests(), [[26, 6]], `${name} / ${snapshotMode}`);
    }
  }
});

test("区间形式不受过期登记影响，点击不会使文本过期", async () => {
  const { app, fake } = await bindFakeNotepad({ initialValue: OLD_TEXT });

  await app.click(EDIT_INDEX);
  await app.selectText(EDIT_INDEX, "needle");
  await app.setValue(EDIT_INDEX, NEW_TEXT);
  await app.selectText(EDIT_INDEX, { start: 3, length: 2 });

  assert.deepEqual(fake.selectRequests(), [
    [12, 6],
    [3, 2],
  ]);
});

test("观察之后元素确实没有 value 时，仍按原样返回 NOT_SELECTABLE", async () => {
  const { app, fake } = await bindFakeNotepad({ initialValue: "" });

  await app.getAXState({ emit: false });
  await assert.rejects(app.selectText(EDIT_INDEX, "needle"), (error) => {
    assert.equal(error.code, "NOT_SELECTABLE");
    assert.match(error.message, /exposed no value/u);
    return true;
  });
  assert.deepEqual(fake.selectRequests(), []);
});
