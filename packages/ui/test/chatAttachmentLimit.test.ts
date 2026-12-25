import assert from "node:assert/strict";
import { register } from "node:module";
import test, { after } from "node:test";
import { JSDOM } from "jsdom";
import { act, createElement, type DragEvent } from "react";
import type { IPlatformService } from "@tcode/shared";
import type { IServiceAccessor } from "@tcode/services";
import type { AttachmentRef } from "@tcode/shared/tcode-protocol-v4";
import type { ComposerAttachmentsApi } from "../src/v4/composer/useComposerAttachments.js";

const dom = new JSDOM("<!doctype html><html><body></body></html>", {
  pretendToBeVisual: true,
  url: "http://tcode.test/",
});
Object.assign(globalThis, {
  window: dom.window,
  document: dom.window.document,
  HTMLElement: dom.window.HTMLElement,
  HTMLInputElement: dom.window.HTMLInputElement,
  Node: dom.window.Node,
  Element: dom.window.Element,
  Event: dom.window.Event,
  CustomEvent: dom.window.CustomEvent,
  requestAnimationFrame: dom.window.requestAnimationFrame.bind(dom.window),
  cancelAnimationFrame: dom.window.cancelAnimationFrame.bind(dom.window),
});
Object.defineProperty(globalThis, "navigator", {
  configurable: true,
  value: dom.window.navigator,
});
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

register(
  `data:text/javascript,${encodeURIComponent(
    `export async function load(url, context, nextLoad) {
  if (/\\.(png|svg|jpe?g|webp|gif)$/.test(url)) {
    return { format: "module", shortCircuit: true, source: 'export default "data:image/png;base64,";' };
  }
  if (url.endsWith(".css")) {
    return { format: "module", shortCircuit: true, source: "export {};" };
  }
  return nextLoad(url, context);
}`,
  )}`,
);

const { createRoot } = await import("react-dom/client");
const { MAX_CHAT_ATTACHMENTS, restoreChatComposerAttachment, serializeChatComposerAttachment } =
  await import("../src/lib/chatAttachments.js");
const { uploadComposerAttachment } = await import("../src/v4/composer/attachmentUpload.js");
const { useComposerAttachments, replaceComposerAttachmentsForScope } =
  await import("../src/v4/composer/useComposerAttachments.js");
const { useComposerAttachmentUploadStore } =
  await import("../src/store/composerAttachmentUploadStore.js");
const { PlatformProvider } = await import("../src/hooks/usePlatform.js");
const { ServiceProvider } = await import("../src/hooks/useServices.js");
const { TCodeIntlProvider } = await import("../src/i18n/IntlProvider.js");
const { captureImageComposerTarget } = await import("../src/image-preview-editor/index.js");
const zhCN = (await import("../src/i18n/locales/zh-CN.js")).default;
const enUS = (await import("../src/i18n/locales/en-US.js")).default;

test("文本材料使用一致的来源标签，缺少消息数量时不推断为零", async () => {
  const { formatAttachmentSourceLabel } = await import("../src/lib/chatAttachmentMetadata.js");
  const intl = {
    formatMessage: ({ id }: { id: string }, values?: Record<string, string | number>) =>
      zhCN[id]!.replace("{count}", String(values?.count)),
  };
  assert.equal(
    formatAttachmentSourceLabel({ sourceKind: "topic-history", messageCount: 5 }, intl),
    "话题历史 · 5 条消息",
  );
  assert.equal(
    formatAttachmentSourceLabel({ sourceKind: "topic-history", messageCount: 0 }, intl),
    "话题历史 · 0 条消息",
  );
  assert.equal(formatAttachmentSourceLabel({ sourceKind: "topic-history" }, intl), undefined);
  assert.equal(formatAttachmentSourceLabel({ sourceKind: "clipboard-text" }, intl), "粘贴文本");
  assert.equal(formatAttachmentSourceLabel({ messageCount: 3 }, intl), undefined);
});

test("粘贴文本有行数才显示描述，编辑时恢复的文件引用不显示零行", async () => {
  const { formatClipboardTextDescription, formatAttachmentSourceLabel } =
    await import("../src/lib/chatAttachmentMetadata.js");
  const { createClipboardTextPathComposerAttachment } =
    await import("../src/lib/chatAttachments.js");
  const intl = {
    formatMessage: ({ id }: { id: string }, values?: Record<string, string | number>) =>
      zhCN[id]!.replace("{lineCount}", String(values?.lineCount)),
  };
  const text = `${"长文本".repeat(5000)}\n标记\n结尾`;
  const file = {
    filename: "pasted-text-20261201-120000-a1b2c3d4.txt",
    localPath: "C:/workspace/.tcode/tmp/paste-attachments/pasted-text-20261201-120000-a1b2c3d4.txt",
    mimeType: "text/plain" as const,
    sizeBytes: Buffer.byteLength(text),
  };
  const draft = createClipboardTextPathComposerAttachment(text, file);
  assert.equal(formatClipboardTextDescription(draft.lineCount, "zh-CN", intl), "3 行");
  assert.equal(formatClipboardTextDescription(0, "zh-CN", intl), "0 行");

  const restored = restoreChatComposerAttachment({
    ...file,
    kind: "file",
    sourceKind: "clipboard-text",
  });
  assert.equal(restored.localPath, file.localPath);
  assert.equal(formatAttachmentSourceLabel(restored, intl), "粘贴文本");
  assert.equal(formatClipboardTextDescription(restored.lineCount, "zh-CN", intl), undefined);
});

after(async () => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 3400));
  });
  dom.window.close();
});

interface PlatformController {
  platform: IPlatformService;
  emitOpenAttachmentPaths(paths: string[]): void;
  tempTextAttachmentCalls(): number;
  removedTempTextAttachments(): string[];
}

interface ComposerHarness {
  api(): ComposerAttachmentsApi;
  input(): HTMLInputElement;
  platform: PlatformController;
  chooseFiles(files: File[]): Promise<void>;
  setScopeId(scopeId: string): Promise<void>;
  dispose(): Promise<void>;
}

function createPlatformController(options?: {
  beforeCreateTempTextAttachment?: () => Promise<void>;
}): PlatformController {
  let openAttachmentPathsHandler: ((paths: string[]) => void) | undefined;
  let tempTextAttachmentCalls = 0;
  const removedTempTextAttachments: string[] = [];
  const platform = {
    getPathForFile: () => null,
    createLocalMediaPreviewUrl: (path: string) => `local-preview://${encodeURIComponent(path)}`,
    createTempTextAttachment: async ({ text, filename }: { text: string; filename?: string }) => {
      tempTextAttachmentCalls += 1;
      await options?.beforeCreateTempTextAttachment?.();
      const resolvedFilename = filename ?? "pasted-text.txt";
      return {
        filename: resolvedFilename,
        localPath: `/temp/${resolvedFilename}`,
        mimeType: "text/plain" as const,
        sizeBytes: new TextEncoder().encode(text).byteLength,
      };
    },
    removeTempTextAttachment: async ({ localPath }: { localPath: string }) => {
      removedTempTextAttachments.push(localPath);
      return true;
    },
    onOpenAttachmentPaths: (handler: (paths: string[]) => void) => {
      openAttachmentPathsHandler = handler;
      return () => {
        if (openAttachmentPathsHandler === handler) {
          openAttachmentPathsHandler = undefined;
        }
      };
    },
  } as unknown as IPlatformService;

  return {
    platform,
    emitOpenAttachmentPaths(paths) {
      assert.ok(openAttachmentPathsHandler, "useComposerAttachments 应注册系统打开文件回放入口");
      openAttachmentPathsHandler(paths);
    },
    tempTextAttachmentCalls: () => tempTextAttachmentCalls,
    removedTempTextAttachments: () => [...removedTempTextAttachments],
  };
}

function createServices(): IServiceAccessor {
  return {
    promptAttachmentTransferService: {
      stage: async () => {
        throw new Error("测试不应触发远端暂存");
      },
      adopt: async () => {
        throw new Error("测试不应触发远端接管");
      },
      cancel: async () => {
        throw new Error("测试不应触发远端取消");
      },
      cleanup: async () => {
        throw new Error("测试不应触发远端清理");
      },
      onDynamicProgress: () => () => {},
    },
  } as unknown as IServiceAccessor;
}

function makeFile(name: string, content = "attachment", type = "text/plain"): File {
  return new File([content], name, { type });
}

function makeAttachmentRef(index: number): AttachmentRef {
  return {
    ref: `/session/attachments/${index}`,
    fileName: `restored-${index}.txt`,
    mime: "text/plain",
    bytes: index,
  };
}

async function mountComposer(options: {
  locale: "zh-CN" | "en-US";
  scopeId?: string;
  beforeCreateTempTextAttachment?: () => Promise<void>;
}): Promise<ComposerHarness> {
  useComposerAttachmentUploadStore.setState({ scopes: {} });
  const platform = createPlatformController({
    beforeCreateTempTextAttachment: options.beforeCreateTempTextAttachment,
  });
  const services = createServices();
  const workspacePath = "/workspace/attachments-limit";
  let scopeId = options.scopeId ?? "scope";
  let currentApi: ComposerAttachmentsApi | null = null;
  const container = dom.window.document.createElement("div");
  dom.window.document.body.appendChild(container);
  const root = createRoot(container);

  function Probe() {
    const api = useComposerAttachments({
      workspacePath,
      scopeId,
      attachmentPut: async () => {
        throw new Error("测试不应触发附件上传");
      },
      attachmentSessionId: null,
      listenAddToChatEvents: true,
    });
    currentApi = api;
    return createElement("input", {
      type: "file",
      multiple: true,
      "data-testid": "attachment-input",
      ref: api.attachmentInputRef,
      onChange: api.handleAttachmentInputChange,
    });
  }

  const renderTree = () =>
    createElement(
      PlatformProvider,
      { platform: platform.platform },
      createElement(
        ServiceProvider,
        { services },
        createElement(TCodeIntlProvider, { initialLocale: options.locale }, createElement(Probe)),
      ),
    );

  await act(async () => {
    root.render(renderTree());
    await Promise.resolve();
  });

  const getApi = () => {
    assert.ok(currentApi, "composer hook 应已完成挂载");
    return currentApi;
  };
  const getInput = () => {
    const input = container.querySelector('input[data-testid="attachment-input"]');
    assert.ok(input instanceof dom.window.HTMLInputElement, "应渲染真实文件选择输入框");
    return input;
  };

  return {
    api: getApi,
    input: getInput,
    platform,
    async chooseFiles(files) {
      const input = getInput();
      Object.defineProperty(input, "files", {
        configurable: true,
        value: files,
      });
      await act(async () => {
        input.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
        await Promise.resolve();
      });
    },
    async setScopeId(nextScopeId) {
      scopeId = nextScopeId;
      await act(async () => {
        root.render(renderTree());
        await Promise.resolve();
      });
    },
    async dispose() {
      await act(async () => {
        currentApi?.clearAttachments();
        root.unmount();
        await Promise.resolve();
      });
      container.remove();
      useComposerAttachmentUploadStore.setState({ scopes: {} });
    },
  };
}

async function addAttachmentFiles(harness: ComposerHarness, files: File[]): Promise<string[]> {
  let accepted: string[] = [];
  await act(async () => {
    accepted = harness.api().addAttachmentFiles(files);
    await Promise.resolve();
  });
  return accepted;
}

function makeDropEvent(files: File[]): {
  event: DragEvent<HTMLElement>;
  prevented: () => boolean;
} {
  let prevented = false;
  const event = {
    dataTransfer: {
      types: ["Files"],
      files,
      items: files.map(() => ({ kind: "file" })),
    },
    currentTarget: dom.window.document.body,
    relatedTarget: null,
    preventDefault() {
      prevented = true;
    },
    stopPropagation() {},
  } as unknown as DragEvent<HTMLElement>;
  return { event, prevented: () => prevented };
}

function makePasteEvent(
  files: File[],
  text = "",
): {
  event: Parameters<ComposerAttachmentsApi["handlePaste"]>[0];
  prevented: () => boolean;
  stopped: () => boolean;
} {
  let prevented = false;
  let stopped = false;
  const event = {
    clipboardData: {
      files,
      types: files.length > 0 ? ["Files"] : ["text/plain"],
      getData: (type: string) => (type === "text/plain" ? text : ""),
    },
    preventDefault() {
      prevented = true;
    },
    stopPropagation() {
      stopped = true;
    },
  } as unknown as Parameters<ComposerAttachmentsApi["handlePaste"]>[0];
  return {
    event,
    prevented: () => prevented,
    stopped: () => stopped,
  };
}

function countOccurrences(text: string | null, expected: string): number {
  if (!text) return 0;
  return text.split(expected).length - 1;
}

async function waitForToastOccurrence(expected: string, previousCount: number): Promise<string> {
  const deadline = Date.now() + 1500;
  while (Date.now() < deadline) {
    const host = dom.window.document.getElementById("tcode-toast-host");
    const text = host?.textContent ?? "";
    if (countOccurrences(text, expected) > previousCount) {
      return text;
    }
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
  }
  throw new Error(`等待超限提示失败，预期文案：${expected}`);
}

test("MAX_CHAT_ATTACHMENTS=10，8/9 个附件可继续添加，第 11 个拒绝且删除后能补到 10", async () => {
  assert.equal(MAX_CHAT_ATTACHMENTS, 10);
  const harness = await mountComposer({ locale: "zh-CN", scopeId: "limit-core" });
  try {
    const firstEight = Array.from({ length: 8 }, (_, index) =>
      makeFile(`file-${String(index + 1).padStart(2, "0")}.txt`),
    );
    const initialIds = await addAttachmentFiles(harness, firstEight);
    assert.equal(initialIds.length, 8);
    assert.deepEqual(
      harness.api().attachments.map((attachment) => attachment.filename),
      firstEight.map((file) => file.name),
    );

    let pickerClicks = 0;
    const input = harness.input();
    input.addEventListener("click", () => {
      pickerClicks += 1;
    });
    await act(async () => {
      harness.api().openAttachmentPicker();
    });
    assert.equal(pickerClicks, 1, "8 个附件时仍应继续打开文件选择器");

    await harness.chooseFiles([makeFile("file-09.txt")]);
    assert.equal(harness.api().attachments.length, 9);
    assert.equal(harness.api().attachments[8]?.filename, "file-09.txt");

    const tenthIds = await addAttachmentFiles(harness, [makeFile("file-10.txt")]);
    assert.equal(tenthIds.length, 1);
    const tenNames = harness.api().attachments.map((attachment) => attachment.filename);
    assert.equal(tenNames.length, 10);
    assert.equal(tenNames[9], "file-10.txt");

    await act(async () => {
      harness.api().openAttachmentPicker();
    });
    assert.equal(pickerClicks, 1, "达到 10 个后不应再打开文件选择器");

    const rejectedIds = await addAttachmentFiles(harness, [
      makeFile("file-11.txt"),
      makeFile("file-12.txt"),
    ]);
    assert.deepEqual(rejectedIds, []);
    assert.deepEqual(
      harness.api().attachments.map((attachment) => attachment.filename),
      tenNames,
      "第 11 个及其后的附件被拒绝时不得丢失已有 10 个",
    );

    const removedId = initialIds[4]!;
    await act(async () => {
      harness.api().removeAttachment(removedId);
      await Promise.resolve();
    });
    assert.equal(harness.api().attachments.length, 9);
    assert.equal(
      harness.api().attachments.some((attachment) => attachment.id === removedId),
      false,
    );

    await harness.chooseFiles([makeFile("replacement.txt")]);
    const refilledNames = harness.api().attachments.map((attachment) => attachment.filename);
    assert.equal(refilledNames.length, 10);
    assert.equal(refilledNames.includes("file-05.txt"), false);
    assert.equal(refilledNames[9], "replacement.txt");
    assert.deepEqual(
      refilledNames.slice(0, 9),
      tenNames.filter((name) => name !== "file-05.txt"),
    );

    const atCapacityReplacement = await addAttachmentFiles(harness, [makeFile("file-13.txt")]);
    assert.deepEqual(atCapacityReplacement, []);
    assert.deepEqual(
      harness.api().attachments.map((attachment) => attachment.filename),
      refilledNames,
    );
  } finally {
    await harness.dispose();
  }
});

test("文件选择、拖放、粘贴、系统打开回放、图片导出与程序化入口共享 10 个上限", async () => {
  const harness = await mountComposer({ locale: "zh-CN", scopeId: "limit-entries" });
  try {
    const drop = makeDropEvent([makeFile("drop-1.txt"), makeFile("drop-2.txt")]);
    await act(async () => {
      harness.api().handleDropComposer(drop.event);
      await Promise.resolve();
    });
    assert.equal(drop.prevented(), true);
    assert.equal(harness.api().attachments.length, 2);

    const input = harness.input();
    Object.defineProperty(input, "value", {
      configurable: true,
      writable: true,
      value: "C:\\fakepath\\picker.txt",
    });
    await harness.chooseFiles([makeFile("picker-3.txt"), makeFile("picker-4.txt")]);
    assert.equal(input.value, "", "文件选择完成后应重置 input.value 以允许再次选择同名文件");
    assert.equal(harness.api().attachments.length, 4);

    const paste = makePasteEvent([makeFile("paste-5.txt"), makeFile("paste-6.txt")]);
    await act(async () => {
      harness.api().handlePaste(paste.event);
      await Promise.resolve();
    });
    assert.equal(paste.prevented(), true);
    assert.equal(paste.stopped(), true);
    assert.equal(harness.api().attachments.length, 6);

    await act(async () => {
      harness.platform.emitOpenAttachmentPaths(["/opened/open-7.txt", "/opened/open-8.pdf"]);
      await Promise.resolve();
    });
    assert.equal(harness.api().attachments.length, 8);
    assert.equal(harness.api().attachments[6]?.filename, "open-7.txt");
    assert.equal(harness.api().attachments[7]?.filename, "open-8.pdf");
    assert.equal(
      harness.api().attachments[7]?.objectUrl,
      `local-preview://${encodeURIComponent("/opened/open-8.pdf")}`,
    );

    const longText = "p".repeat(15 * 1024);
    const textPaste = makePasteEvent([], longText);
    await act(async () => {
      harness.api().handlePaste(textPaste.event);
      await Promise.resolve();
      await Promise.resolve();
    });
    assert.equal(textPaste.prevented(), true);
    assert.equal(harness.api().attachments.length, 9, "长文本粘贴应通过同一上限加入一个附件");
    assert.equal(harness.api().attachments[8]?.sourceKind, "clipboard-text");

    const imageTarget = captureImageComposerTarget();
    assert.ok(imageTarget, "composer 挂载后应注册图片导出接收目标");
    let imageAccepted = false;
    await act(async () => {
      imageAccepted = imageTarget.append(makeFile("canvas-10.png", "png", "image/png"));
      await Promise.resolve();
    });
    assert.equal(imageAccepted, true);
    const tenNames = harness.api().attachments.map((attachment) => attachment.filename);
    assert.equal(tenNames.length, 10);
    assert.equal(tenNames[9], "canvas-10.png");

    const programmatic = await addAttachmentFiles(harness, [makeFile("api-11.txt")]);
    assert.deepEqual(programmatic, []);
    await harness.chooseFiles([makeFile("picker-11.txt")]);
    const dropAtLimit = makeDropEvent([makeFile("drop-11.txt")]);
    await act(async () => {
      harness.api().handleDropComposer(dropAtLimit.event);
      await Promise.resolve();
    });
    assert.equal(dropAtLimit.prevented(), true, "满额后的拖放仍应消费文件拖放事件");
    const pasteAtLimit = makePasteEvent([makeFile("paste-11.txt")]);
    await act(async () => {
      harness.api().handlePaste(pasteAtLimit.event);
      await Promise.resolve();
    });
    assert.equal(pasteAtLimit.prevented(), true, "满额后的文件粘贴仍应消费粘贴事件");
    await act(async () => {
      harness.platform.emitOpenAttachmentPaths(["/opened/open-11.txt"]);
      await Promise.resolve();
    });
    let rejectedImage = true;
    await act(async () => {
      rejectedImage = imageTarget.append(makeFile("canvas-11.png", "png", "image/png"));
      await Promise.resolve();
    });
    assert.equal(rejectedImage, false, "第 11 个图片导出应被接收目标拒绝");

    let pickerClicks = 0;
    input.addEventListener("click", () => {
      pickerClicks += 1;
    });
    await act(async () => {
      harness.api().openAttachmentPicker();
    });
    assert.equal(pickerClicks, 0, "达到 10 个后文件选择入口不应继续打开选择器");

    const batchAtLimit = await addAttachmentFiles(harness, [
      makeFile("batch-11.txt"),
      makeFile("batch-12.txt"),
      makeFile("batch-13.txt"),
    ]);
    assert.deepEqual(batchAtLimit, [], "满额批量添加不得产生部分添加");
    assert.deepEqual(
      harness.api().attachments.map((attachment) => attachment.filename),
      tenNames,
      "所有入口共享同一上限，拒绝项不得改变已有 10 个附件",
    );
  } finally {
    await harness.dispose();
  }
});

test("zh-CN 与 en-US 超限提示使用真实 formatMessage 和 count=10", async () => {
  const cases = [
    {
      locale: "zh-CN" as const,
      scopeId: "limit-toast-zh",
      message: zhCN["chat.attachments.maxFiles"]!.replaceAll(
        "{count}",
        String(MAX_CHAT_ATTACHMENTS),
      ),
    },
    {
      locale: "en-US" as const,
      scopeId: "limit-toast-en",
      message: enUS["chat.attachments.maxFiles"]!.replaceAll(
        "{count}",
        String(MAX_CHAT_ATTACHMENTS),
      ),
    },
  ];

  for (const testCase of cases) {
    const harness = await mountComposer({
      locale: testCase.locale,
      scopeId: testCase.scopeId,
    });
    try {
      await addAttachmentFiles(
        harness,
        Array.from({ length: MAX_CHAT_ATTACHMENTS }, (_, index) =>
          makeFile(`${testCase.locale}-${index + 1}.txt`),
        ),
      );
      const hostBefore = dom.window.document.getElementById("tcode-toast-host");
      const beforeCount = countOccurrences(hostBefore?.textContent ?? "", testCase.message);
      await act(async () => {
        harness.api().openAttachmentPicker();
        await Promise.resolve();
      });
      const hostText = await waitForToastOccurrence(testCase.message, beforeCount);
      assert.equal(countOccurrences(hostText, testCase.message), beforeCount + 1);
      assert.equal(
        hostText.includes(testCase.message.replace(String(MAX_CHAT_ATTACHMENTS), "8")),
        false,
        "超限提示不应继续使用旧的 8 个附件文案",
      );
    } finally {
      await harness.dispose();
    }
  }
});

test("会话接管附件恢复入口在 10 个上限内恢复 ready 项，满额后拒绝追加", async () => {
  const harness = await mountComposer({ locale: "zh-CN", scopeId: "limit-restore" });
  try {
    const attachmentRefs = Array.from({ length: MAX_CHAT_ATTACHMENTS }, (_, index) =>
      makeAttachmentRef(index + 1),
    );
    let restored = false;
    await act(async () => {
      restored = harness.api().restoreSessionOwnedAttachments(attachmentRefs);
      await Promise.resolve();
    });
    assert.equal(restored, true);
    assert.deepEqual(
      harness.api().attachments.map((attachment) => attachment.filename),
      attachmentRefs.map((attachment) => attachment.fileName),
    );
    assert.equal(
      harness
        .api()
        .attachments.every(
          (attachment) =>
            attachment.referenceOwnership === "session" && attachment.uploadStatus === "ready",
        ),
      true,
    );

    const addedAtLimit = await addAttachmentFiles(harness, [makeFile("over-cap.txt")]);
    assert.deepEqual(addedAtLimit, []);

    await act(async () => {
      restored = harness
        .api()
        .restoreSessionOwnedAttachments([makeAttachmentRef(MAX_CHAT_ATTACHMENTS + 1)]);
      await Promise.resolve();
    });
    assert.equal(restored, false, "已有附件时再次恢复不得替换或追加到满额列表");
    assert.equal(harness.api().attachments.length, MAX_CHAT_ATTACHMENTS);
  } finally {
    await harness.dispose();
  }
});

test("会话接管附件恢复超过 10 个时截断并提示上限，编辑 scope 替换同样受限", async () => {
  const attachmentRefs = Array.from({ length: MAX_CHAT_ATTACHMENTS + 2 }, (_, index) =>
    makeAttachmentRef(index + 1),
  );
  const harness = await mountComposer({ locale: "zh-CN", scopeId: "limit-restore-overflow" });
  try {
    const expectedMessage = zhCN["chat.attachments.maxFiles"]!.replaceAll(
      "{count}",
      String(MAX_CHAT_ATTACHMENTS),
    );
    const hostBefore = dom.window.document.getElementById("tcode-toast-host");
    const beforeCount = countOccurrences(hostBefore?.textContent ?? "", expectedMessage);
    let restored = false;
    await act(async () => {
      restored = harness.api().restoreSessionOwnedAttachments(attachmentRefs);
      await Promise.resolve();
    });
    assert.equal(restored, true);
    assert.equal(harness.api().attachments.length, MAX_CHAT_ATTACHMENTS);
    assert.deepEqual(
      harness.api().attachments.map((attachment) => attachment.filename),
      attachmentRefs.slice(0, MAX_CHAT_ATTACHMENTS).map((attachment) => attachment.fileName),
      "恢复入口必须截断到 10 个并保留顺序",
    );
    const hostText = await waitForToastOccurrence(expectedMessage, beforeCount);
    assert.ok(countOccurrences(hostText, expectedMessage) >= beforeCount + 1);
  } finally {
    await harness.dispose();
  }

  const replaced = replaceComposerAttachmentsForScope(
    "/workspace/attachments-limit",
    undefined,
    "limit-edit-scope",
    attachmentRefs,
  );
  assert.equal(replaced.length, MAX_CHAT_ATTACHMENTS);
  assert.deepEqual(
    replaced.map((attachment) => attachment.filename),
    attachmentRefs.slice(0, MAX_CHAT_ATTACHMENTS).map((attachment) => attachment.fileName),
  );
  useComposerAttachmentUploadStore.setState({ scopes: {} });
});

test("满 10 个附件后粘贴长文本先校验槽位，不创建无主临时文件", async () => {
  const harness = await mountComposer({ locale: "zh-CN", scopeId: "limit-long-text-full" });
  try {
    await addAttachmentFiles(
      harness,
      Array.from({ length: MAX_CHAT_ATTACHMENTS }, (_, index) => makeFile(`full-${index + 1}.txt`)),
    );
    const expectedMessage = zhCN["chat.attachments.maxFiles"]!.replaceAll(
      "{count}",
      String(MAX_CHAT_ATTACHMENTS),
    );
    const hostBefore = dom.window.document.getElementById("tcode-toast-host");
    const beforeCount = countOccurrences(hostBefore?.textContent ?? "", expectedMessage);
    const paste = makePasteEvent([], "p".repeat(15 * 1024));
    await act(async () => {
      harness.api().handlePaste(paste.event);
      await Promise.resolve();
    });
    assert.equal(paste.prevented(), true);
    assert.equal(harness.platform.tempTextAttachmentCalls(), 0, "满额时不得先落盘再拒绝");
    assert.equal(harness.api().attachments.length, MAX_CHAT_ATTACHMENTS);
    await waitForToastOccurrence(expectedMessage, beforeCount);
  } finally {
    await harness.dispose();
  }
});

test("粘贴长文本创建期间切换 scope，旧回调不写入旧 scope 也不污染新 scope 错误", async () => {
  let gateStartedResolve!: () => void;
  const gateStarted = new Promise<void>((resolve) => {
    gateStartedResolve = resolve;
  });
  let releaseGate!: () => void;
  const gate = new Promise<void>((resolve) => {
    releaseGate = resolve;
  });
  const harness = await mountComposer({
    locale: "zh-CN",
    scopeId: "limit-scope-origin",
    beforeCreateTempTextAttachment: async () => {
      gateStartedResolve();
      await gate;
    },
  });
  try {
    const originScopeKey = harness.api().scopeKey;
    const paste = makePasteEvent([], "q".repeat(15 * 1024));
    await act(async () => {
      harness.api().handlePaste(paste.event);
      await Promise.resolve();
    });
    await gateStarted;
    await harness.setScopeId("limit-scope-destination");
    assert.notEqual(harness.api().scopeKey, originScopeKey);
    await act(async () => {
      releaseGate();
      await gate;
      await Promise.resolve();
      await Promise.resolve();
    });
    assert.equal(harness.platform.tempTextAttachmentCalls(), 1);
    assert.equal(harness.platform.removedTempTextAttachments().length, 1, "丢弃的临时文本必须删除");
    assert.match(harness.platform.removedTempTextAttachments()[0] ?? "", /^\/temp\//u);
    assert.equal(harness.api().attachments.length, 0, "新 scope 不得收到旧 scope 的粘贴结果");
    assert.equal(
      useComposerAttachmentUploadStore.getState().scopes[originScopeKey]?.length ?? 0,
      0,
    );
    assert.equal(harness.api().attachmentError, null, "旧 scope 异步回调不得在新 scope 写错误");
  } finally {
    await harness.dispose();
  }
});

test("粘贴长文本创建期间其他入口补满附件槽位，拒绝后删除本次临时文件", async () => {
  let gateStartedResolve!: () => void;
  const gateStarted = new Promise<void>((resolve) => {
    gateStartedResolve = resolve;
  });
  let releaseGate!: () => void;
  const gate = new Promise<void>((resolve) => {
    releaseGate = resolve;
  });
  const harness = await mountComposer({
    locale: "zh-CN",
    scopeId: "limit-long-text-race",
    beforeCreateTempTextAttachment: async () => {
      gateStartedResolve();
      await gate;
    },
  });
  try {
    await addAttachmentFiles(
      harness,
      Array.from({ length: MAX_CHAT_ATTACHMENTS - 1 }, (_, index) =>
        makeFile(`race-${index + 1}.txt`),
      ),
    );
    const paste = makePasteEvent([], "r".repeat(15 * 1024));
    await act(async () => {
      harness.api().handlePaste(paste.event);
      await Promise.resolve();
    });
    await gateStarted;
    await addAttachmentFiles(harness, [makeFile("race-last.txt")]);
    assert.equal(harness.api().attachments.length, MAX_CHAT_ATTACHMENTS);
    await act(async () => {
      releaseGate();
      await gate;
      await Promise.resolve();
      await Promise.resolve();
    });
    assert.equal(harness.platform.tempTextAttachmentCalls(), 1);
    assert.equal(harness.api().attachments.length, MAX_CHAT_ATTACHMENTS);
    assert.equal(harness.platform.removedTempTextAttachments().length, 1);
  } finally {
    await harness.dispose();
  }
});

test("粘贴长文本创建期间组件卸载，返回后仍删除本次临时文件", async () => {
  let gateStartedResolve!: () => void;
  const gateStarted = new Promise<void>((resolve) => {
    gateStartedResolve = resolve;
  });
  let releaseGate!: () => void;
  const gate = new Promise<void>((resolve) => {
    releaseGate = resolve;
  });
  const harness = await mountComposer({
    locale: "zh-CN",
    scopeId: "limit-long-text-unmount",
    beforeCreateTempTextAttachment: async () => {
      gateStartedResolve();
      await gate;
    },
  });
  const paste = makePasteEvent([], "u".repeat(15 * 1024));
  await act(async () => {
    harness.api().handlePaste(paste.event);
    await Promise.resolve();
  });
  await gateStarted;
  await harness.dispose();
  await act(async () => {
    releaseGate();
    await gate;
    await Promise.resolve();
    await Promise.resolve();
  });
  assert.equal(harness.platform.tempTextAttachmentCalls(), 1);
  assert.equal(harness.platform.removedTempTextAttachments().length, 1);
});

test("用户移除或清空已接受的粘贴文本附件时回收临时文件，按提交清理不删除", async () => {
  const harness = await mountComposer({ locale: "zh-CN", scopeId: "limit-pasted-cleanup" });
  try {
    const pasteAndWait = async () => {
      const paste = makePasteEvent([], "v".repeat(15 * 1024));
      await act(async () => {
        harness.api().handlePaste(paste.event);
        await Promise.resolve();
        await Promise.resolve();
      });
      assert.equal(harness.api().attachments.length, 1);
      return harness.api().attachments[0]!;
    };

    const first = await pasteAndWait();
    assert.equal(first.sourceKind, "clipboard-text");
    assert.ok(first.localPath?.startsWith("/temp/"));
    await act(async () => {
      harness.api().removeAttachment(first.id);
    });
    assert.equal(harness.api().attachments.length, 0);
    assert.deepEqual(harness.platform.removedTempTextAttachments(), [first.localPath]);

    const second = await pasteAndWait();
    await act(async () => {
      harness.api().clearAttachments();
    });
    assert.equal(harness.api().attachments.length, 0);
    assert.deepEqual(harness.platform.removedTempTextAttachments(), [
      first.localPath,
      second.localPath,
    ]);

    const third = await pasteAndWait();
    await act(async () => {
      harness.api().clearAttachments([third.id]);
    });
    assert.equal(harness.api().attachments.length, 0);
    assert.equal(
      harness.platform.removedTempTextAttachments().length,
      2,
      "发送后按附件 id 结算清理时，临时文件可能仍被会话引用，不得提前删除",
    );
  } finally {
    await harness.dispose();
  }
});

test("本地长文本粘贴的零拷贝引用保留来源标记并原样交给发送链路", async () => {
  const harness = await mountComposer({ locale: "zh-CN", scopeId: "limit-local-zero-copy-source" });
  try {
    const text = "本地长文本附件".repeat(3 * 1024);
    const paste = makePasteEvent([], text);
    await act(async () => {
      harness.api().handlePaste(paste.event);
      await Promise.resolve();
      await Promise.resolve();
    });

    const attachment = harness.api().attachments[0];
    assert.ok(attachment);
    assert.equal(attachment.localZeroCopy, true);
    assert.equal(attachment.attachmentRef?.sourceKind, "clipboard-text");
    assert.equal(attachment.attachmentRef?.bytes, new TextEncoder().encode(text).byteLength);

    const refs = await harness.api().prepareForSend();
    assert.ok(refs);
    assert.equal(refs.length, 1);
    assert.equal(refs[0]?.ref, attachment.localPath);
    assert.equal(refs[0]?.sourceKind, "clipboard-text");
  } finally {
    await harness.dispose();
  }
});

test("附件来源与消息数量在恢复、序列化、上传引用和编辑态预置中完整保留", async () => {
  const cases = [
    {
      kind: "file" as const,
      filename: "history.txt",
      mimeType: "text/plain",
      sizeBytes: 12,
      localPath: "/tmp/history.txt",
      sourceKind: "topic-history" as const,
      messageCount: 5,
    },
    {
      kind: "file" as const,
      filename: "pasted.txt",
      mimeType: "text/plain",
      sizeBytes: 3,
      textContent: "abc",
      sourceKind: "clipboard-text" as const,
      messageCount: 2,
    },
    {
      kind: "file" as const,
      filename: "inline.txt",
      mimeType: "text/plain",
      sizeBytes: 3,
      dataBase64: "YWJj",
      sourceKind: "topic-history" as const,
      messageCount: 7,
    },
  ];
  for (const input of cases) {
    const restored = restoreChatComposerAttachment(input);
    assert.equal(restored.sourceKind, input.sourceKind, `${input.filename} 恢复来源`);
    assert.equal(restored.messageCount, input.messageCount, `${input.filename} 恢复消息数`);
    const serialized = await serializeChatComposerAttachment(restored);
    assert.equal(serialized.kind, "file");
    if (serialized.kind !== "file") continue;
    assert.equal(serialized.sourceKind, input.sourceKind, `${input.filename} 序列化来源`);
    assert.equal(serialized.messageCount, input.messageCount, `${input.filename} 序列化消息数`);
  }

  const uploaded = await uploadComposerAttachment(
    async () => {
      throw new Error("本地路径附件不应触发上传");
    },
    "session-1",
    cases[0]!,
  );
  assert.equal(uploaded?.sourceKind, "topic-history");
  assert.equal(uploaded?.messageCount, 5);

  const preset = replaceComposerAttachmentsForScope("C:\\workspace", undefined, "edit-1", [
    {
      ref: "/tmp/history.txt",
      fileName: "history.txt",
      mime: "text/plain",
      bytes: 12,
      sourceKind: "topic-history",
      messageCount: 5,
    },
  ]);
  assert.equal(preset[0]?.sourceKind, "topic-history");
  assert.equal(preset[0]?.messageCount, 5);
  assert.equal(preset[0]?.attachmentRef?.sourceKind, "topic-history");
  assert.equal(preset[0]?.attachmentRef?.messageCount, 5);
});
