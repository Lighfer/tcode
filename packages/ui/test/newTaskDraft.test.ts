import assert from "node:assert/strict";
import test from "node:test";
import type { ModelSelection } from "@tcode/shared/model-selection";
import type { ModelSelectionView } from "@tcode/services";
import { captureComposerRecentSubmission, readComposerRecent } from "../src/lib/composerRecent.js";
import { resolveComposerModelSelection } from "../src/v4/composer/composerSubmissionConfig.js";
import { initializeNewTaskDraft } from "../src/v4/composer/newTaskDraft.js";

const WORKSPACE_PATH = "C:/Projects/new-task-draft";
const WORKSPACE_IDENTITY = "local:C:/Projects/new-task-draft";

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

class MemoryStorage implements StorageLike {
  readonly values = new Map<string, string>();

  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }

  snapshot(): Record<string, string> {
    return Object.fromEntries(this.values);
  }
}

const originalWindowDescriptor = Object.getOwnPropertyDescriptor(globalThis, "window");

function withWindowStorage<T>(storage: MemoryStorage, run: () => T): T {
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: { localStorage: storage },
  });
  try {
    return run();
  } finally {
    if (originalWindowDescriptor) {
      Object.defineProperty(globalThis, "window", originalWindowDescriptor);
    } else {
      Reflect.deleteProperty(globalThis, "window");
    }
  }
}

function provider(providerId: string, models: Record<string, readonly string[]>) {
  return {
    providerId,
    providerName: providerId,
    templateId: providerId,
    config: {},
    models: Object.entries(models).map(([modelId, values]) => ({
      modelId,
      config: { optionSpecs: { reasoningLevel: { values } } },
    })),
  };
}

function makeView(
  providers: ReturnType<typeof provider>[],
  preferredSelection?: ModelSelection,
): ModelSelectionView {
  return {
    revision: 1,
    providers,
    ...(preferredSelection ? { preferredSelection } : {}),
  } as unknown as ModelSelectionView;
}

function seedRecent(storage: MemoryStorage, modelSelection: ModelSelection): void {
  const accept = captureComposerRecentSubmission(
    WORKSPACE_PATH,
    { modelSelection, mode: "build" },
    WORKSPACE_IDENTITY,
    storage,
  );
  accept();
}

test("空白新建任务为失效档位补同模型最高可用档，不改写 Recent", () => {
  const storage = new MemoryStorage();
  seedRecent(storage, {
    providerId: "custom",
    modelId: "reasoner",
    options: { reasoningLevel: "off" },
  });
  const before = storage.snapshot();
  const view = makeView([provider("custom", { reasoner: ["low", "high"] })]);

  const draft = withWindowStorage(storage, () =>
    initializeNewTaskDraft({ text: "", updatedAt: 0 }, WORKSPACE_PATH, WORKSPACE_IDENTITY, view),
  );

  assert.deepEqual(draft.modelSelection, {
    providerId: "custom",
    modelId: "reasoner",
    options: { reasoningLevel: "high" },
  });
  assert.equal(draft.text, "");
  assert.deepEqual(storage.snapshot(), before);
});

test("仍有效的 Recent 档位保持不变，不主动升到最高档", () => {
  const storage = new MemoryStorage();
  seedRecent(storage, {
    providerId: "custom",
    modelId: "reasoner",
    options: { reasoningLevel: "low" },
  });
  const view = makeView([provider("custom", { reasoner: ["low", "high"] })]);

  const draft = withWindowStorage(storage, () =>
    initializeNewTaskDraft({ text: "", updatedAt: 0 }, WORKSPACE_PATH, WORKSPACE_IDENTITY, view),
  );
  assert.deepEqual(draft.modelSelection, {
    providerId: "custom",
    modelId: "reasoner",
    options: { reasoningLevel: "low" },
  });
});

test("已有文字或结构化编辑状态的新任务草稿不自动补档，正文与选择保持原样", () => {
  const storage = new MemoryStorage();
  const recent: ModelSelection = {
    providerId: "custom",
    modelId: "reasoner",
    options: { reasoningLevel: "off" },
  };
  seedRecent(storage, recent);
  const view = makeView([provider("custom", { reasoner: ["low", "high"] })]);
  const before = storage.snapshot();

  for (const draft of [
    { text: "已有文字", updatedAt: 0 },
    { text: "", editorStateJson: "{}", updatedAt: 0 },
    {
      text: "",
      mention: {
        id: "file",
        category: "files" as const,
        label: "a.ts",
        value: "a.ts",
        markdown: "@a.ts",
      },
      updatedAt: 0,
    },
  ]) {
    const initialized = withWindowStorage(storage, () =>
      initializeNewTaskDraft(draft, WORKSPACE_PATH, WORKSPACE_IDENTITY, view),
    );
    assert.deepEqual(initialized.modelSelection, recent);
    assert.equal(initialized.text, draft.text);
    assert.equal(
      initialized.editorStateJson,
      "editorStateJson" in draft ? draft.editorStateJson : undefined,
    );
    assert.deepEqual(storage.snapshot(), before);
  }
});

test("Recent 模型不可用时保留原选择身份，不换模型并交给 View 产生明确空态", () => {
  const storage = new MemoryStorage();
  const recent: ModelSelection = {
    providerId: "custom",
    modelId: "removed-model",
    options: { reasoningLevel: "high" },
  };
  seedRecent(storage, recent);
  const preferredSelection: ModelSelection = {
    providerId: "other",
    modelId: "fallback",
    options: { reasoningLevel: "high" },
  };
  const view = makeView([provider("other", { fallback: ["high"] })], preferredSelection);
  const before = storage.snapshot();

  const draft = withWindowStorage(storage, () =>
    initializeNewTaskDraft({ text: "", updatedAt: 0 }, WORKSPACE_PATH, WORKSPACE_IDENTITY, view),
  );
  assert.deepEqual(draft.modelSelection, recent);
  assert.equal(
    resolveComposerModelSelection(draft.modelSelection, {
      effectiveSelection: undefined,
      selectionIssue: "model-not-found",
    }),
    undefined,
  );
  assert.deepEqual(storage.snapshot(), before);
});

test("同模型没有任何可用档位时保留原选择，不伪造空选项", () => {
  const storage = new MemoryStorage();
  const recent: ModelSelection = {
    providerId: "custom",
    modelId: "reasoner",
    options: { reasoningLevel: "off" },
  };
  seedRecent(storage, recent);
  const view = makeView([provider("custom", { reasoner: [] })]);

  const draft = withWindowStorage(storage, () =>
    initializeNewTaskDraft({ text: "", updatedAt: 0 }, WORKSPACE_PATH, WORKSPACE_IDENTITY, view),
  );
  assert.deepEqual(draft.modelSelection, recent);
  assert.equal(
    withWindowStorage(storage, () => readComposerRecent(WORKSPACE_PATH, WORKSPACE_IDENTITY))
      ?.modelSelection?.options?.reasoningLevel,
    "off",
  );
});
