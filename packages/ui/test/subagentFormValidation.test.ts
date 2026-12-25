import assert from "node:assert/strict";
import { register } from "node:module";
import test, { after } from "node:test";
import { JSDOM } from "jsdom";
import { act, createElement } from "react";
import type { AgentSummary } from "@tcode/shared";
import { TCodeIntlProvider } from "../src/i18n/IntlProvider.js";
import zhCN from "../src/i18n/locales/zh-CN.js";

const dom = new JSDOM("<!doctype html><html><body></body></html>");
Object.assign(globalThis, {
  window: dom.window,
  document: dom.window.document,
  HTMLElement: dom.window.HTMLElement,
  HTMLInputElement: dom.window.HTMLInputElement,
  HTMLTextAreaElement: dom.window.HTMLTextAreaElement,
  HTMLButtonElement: dom.window.HTMLButtonElement,
  Element: dom.window.Element,
  Node: dom.window.Node,
  DocumentFragment: dom.window.DocumentFragment,
  Event: dom.window.Event,
  MouseEvent: dom.window.MouseEvent,
});
dom.window.matchMedia =
  dom.window.matchMedia ??
  ((query: string) =>
    ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }) as MediaQueryList);
class ResizeObserverStub {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}
Object.assign(globalThis, { ResizeObserver: ResizeObserverStub });
Object.defineProperty(globalThis, "navigator", {
  configurable: true,
  value: dom.window.navigator,
});
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const { createRoot } = await import("react-dom/client");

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
const { SubagentForm, isReservedSubagentNameError } =
  await import("../src/settings/SubagentsSection.js");

after(() => {
  dom.window.close();
});

function createUnavailableModelAgent(): AgentSummary {
  return {
    id: "agent-custom",
    name: "existing-agent",
    description: "existing description",
    systemPrompt: "existing prompt",
    color: "yellow",
    modelSelection: { providerId: "tcode", modelId: "removed-model" },
    tools: undefined,
    injectAgentsMd: true,
    source: "user",
    scope: "user",
    path: "/tmp/existing-agent.md",
  } as unknown as AgentSummary;
}

async function renderForm(props: Partial<Parameters<typeof SubagentForm>[0]> = {}): Promise<{
  container: HTMLElement;
  root: ReturnType<typeof createRoot>;
  unmount: () => Promise<void>;
}> {
  const container = dom.window.document.createElement("div");
  dom.window.document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(
      createElement(
        TCodeIntlProvider,
        { initialLocale: "zh-CN" },
        createElement(SubagentForm, {
          modelSelectionLoading: false,
          modelSelectGroups: [],
          saving: false,
          onCancel: () => {},
          onSave: async () => {},
          scopeKey: "user",
          workspaceTabs: [],
          onScopeKeyChange: () => {},
          ...props,
        }),
      ),
    );
  });
  return {
    container,
    root,
    unmount: async () => {
      await act(async () => {
        root.unmount();
      });
      container.remove();
    },
  };
}

function getNameInput(container: HTMLElement): HTMLInputElement {
  const input = container.querySelector('input[placeholder="code-reviewer"]');
  assert.ok(input instanceof dom.window.HTMLInputElement, "应找到名称输入框");
  return input;
}

function getDescriptionInput(container: HTMLElement): HTMLInputElement {
  const input = container.querySelector('input[placeholder="展示给模型的简短说明"]');
  assert.ok(input instanceof dom.window.HTMLInputElement, "应找到描述输入框");
  return input;
}

function getPromptTextarea(container: HTMLElement): HTMLTextAreaElement {
  const textarea = container.querySelector("textarea");
  assert.ok(textarea instanceof dom.window.HTMLTextAreaElement, "应找到系统提示词输入框");
  return textarea;
}

async function setControlValue(
  control: HTMLInputElement | HTMLTextAreaElement,
  value: string,
): Promise<void> {
  const prototype =
    control instanceof dom.window.HTMLTextAreaElement
      ? dom.window.HTMLTextAreaElement.prototype
      : dom.window.HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(prototype, "value")?.set;
  assert.ok(setter, "应能取得原生 value setter");
  await act(async () => {
    setter.call(control, value);
    control.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  });
}

async function submitForm(container: HTMLElement): Promise<void> {
  const form = container.querySelector("form");
  assert.ok(form, "应找到表单");
  await act(async () => {
    form.dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true }));
    await Promise.resolve();
  });
}

test("名称字符规则随输入实时提示，提示行保留 3–50 与允许字符说明", async () => {
  const view = await renderForm();
  try {
    const nameInput = getNameInput(view.container);
    assert.match(view.container.textContent ?? "", /3–50 个字符/);
    assert.equal(nameInput.getAttribute("aria-invalid"), "false");

    await setControlValue(nameInput, "bad name");
    assert.match(
      view.container.textContent ?? "",
      new RegExp(zhCN["settings.subagents.form.validation.nameCharacters"].slice(0, 8)),
    );
    assert.equal(nameInput.getAttribute("aria-invalid"), "true");
    assert.doesNotMatch(view.container.textContent ?? "", /3–50 个字符/);

    await setControlValue(nameInput, "valid-name");
    assert.equal(nameInput.getAttribute("aria-invalid"), "false");
    assert.match(view.container.textContent ?? "", /3–50 个字符/);
  } finally {
    await view.unmount();
  }
});

test("保存按钮不因表单错误静默禁用，提交后才显示长度、描述与提示词错误", async () => {
  const view = await renderForm();
  try {
    const saveButton = view.container.querySelector('button[type="submit"]');
    assert.ok(saveButton instanceof dom.window.HTMLButtonElement);
    assert.equal(saveButton.disabled, false, "空表单时保存按钮也应可点击以展示错误");

    await setControlValue(getNameInput(view.container), "ab");
    assert.equal(
      view.container.textContent?.includes(
        zhCN["settings.subagents.form.validation.descriptionRequired"],
      ),
      false,
      "未提交时不应出现描述错误",
    );

    await submitForm(view.container);
    const text = view.container.textContent ?? "";
    assert.match(text, /长度必须在 3 到 50 个字符之间/);
    assert.ok(text.includes(zhCN["settings.subagents.form.validation.descriptionRequired"]));
    assert.ok(text.includes(zhCN["settings.subagents.form.validation.promptRequired"]));
  } finally {
    await view.unmount();
  }
});

test("提交时才显示不可用模型错误；仅在保存中禁用保存按钮", async () => {
  const view = await renderForm({ initial: createUnavailableModelAgent() });
  try {
    assert.equal(
      view.container.textContent?.includes(
        zhCN["settings.subagents.form.validation.modelUnavailable"],
      ),
      false,
    );
    await submitForm(view.container);
    assert.ok(
      view.container.textContent?.includes(
        zhCN["settings.subagents.form.validation.modelUnavailable"],
      ),
    );
    const saveButton = view.container.querySelector('button[type="submit"]');
    assert.ok(saveButton instanceof dom.window.HTMLButtonElement);
    assert.equal(saveButton.disabled, false);
  } finally {
    await view.unmount();
  }

  const savingView = await renderForm({ saving: true });
  try {
    const saveButton = savingView.container.querySelector('button[type="submit"]');
    assert.ok(saveButton instanceof dom.window.HTMLButtonElement);
    assert.equal(saveButton.disabled, true);
  } finally {
    await savingView.unmount();
  }
});

test("服务层保留名错误映射到名称字段，修改名称后清除错误", async () => {
  const savedNames: string[] = [];
  const view = await renderForm({
    onSave: async (config) => {
      savedNames.push(config.name);
      throw new Error(`Agent name "${config.name}" is reserved by a built-in agent`);
    },
  });
  try {
    await setControlValue(getNameInput(view.container), "Explore");
    await setControlValue(getDescriptionInput(view.container), "探索代码库");
    await setControlValue(getPromptTextarea(view.container), "负责探索代码库");
    await submitForm(view.container);

    assert.deepEqual(savedNames, ["Explore"]);
    assert.ok(
      view.container.textContent?.includes(zhCN["settings.subagents.form.validation.nameReserved"]),
    );
    assert.equal(getNameInput(view.container).getAttribute("aria-invalid"), "true");

    await setControlValue(getNameInput(view.container), "explore-code");
    assert.equal(
      view.container.textContent?.includes(zhCN["settings.subagents.form.validation.nameReserved"]),
      false,
    );
    assert.equal(getNameInput(view.container).getAttribute("aria-invalid"), "false");
  } finally {
    await view.unmount();
  }
});

test("保留名错误识别兼容大小写与首尾空白后的服务层文案，不误判普通错误", () => {
  for (const name of ["Explore", "explore", "GENERAL-PURPOSE", "general-purpose"]) {
    assert.equal(
      isReservedSubagentNameError(
        new Error(`Agent name "${name.trim().toLowerCase()}" is reserved by a built-in agent`),
      ),
      true,
      `${name} 应识别为保留名错误`,
    );
  }
  assert.equal(isReservedSubagentNameError(new Error("Agent file already exists")), false);
});
