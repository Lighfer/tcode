import assert from "node:assert/strict";
import { test } from "node:test";
import type { FileMediaPreview, FileTextSlice } from "@tcode/shared";

import {
  PREVIEW_REFRESH_MIN_SPIN_MS,
  buildPreviewRefreshKey,
  createPreviewRefreshState,
  isPreviewRefreshing,
  isSameMediaPreview,
  isSameTextPreview,
  previewRefreshReducer,
  remainingSpinHoldMs,
  resolvePreviewRefreshChannel,
  resolvePreviewRefreshMode,
  type PreviewRefreshChannel,
  type PreviewRefreshMode,
} from "../src/lib/previewRefresh.js";

interface ModeCase {
  name: string;
  sourceType: Parameters<typeof resolvePreviewRefreshMode>[0]["sourceType"];
  path: string | undefined;
  channel: PreviewRefreshChannel;
  expected: PreviewRefreshMode | null;
}

const MODE_CASES: readonly ModeCase[] = [
  {
    name: "按路径读取的文本文件：静默刷新",
    sourceType: "file",
    path: "/ws/docs/a.md",
    channel: "text",
    expected: "silent",
  },
  {
    name: "image 来源：静默刷新",
    sourceType: "image",
    path: "/ws/a.png",
    channel: "image",
    expected: "silent",
  },
  {
    name: "位图扩展名的 file 来源：静默刷新",
    sourceType: "file",
    path: "/ws/a.png",
    channel: "image",
    expected: "silent",
  },
  {
    name: "pdf 来源：重新加载",
    sourceType: "pdf",
    path: "/ws/a.pdf",
    channel: "pdf",
    expected: "reload",
  },
  {
    name: "PDF 扩展名的 file 来源：重新加载",
    sourceType: "file",
    path: "/ws/a.pdf",
    channel: "pdf",
    expected: "reload",
  },
  {
    name: "Word、Excel 等 Office 文件：重新加载",
    sourceType: "file",
    path: "/ws/a.xlsx",
    channel: "office",
    expected: "reload",
  },
  {
    name: "pptx 来源：重新加载",
    sourceType: "pptx",
    path: "/ws/a.pptx",
    channel: "pptx",
    expected: "reload",
  },
  {
    name: "PPTX 扩展名的 file 来源：重新加载",
    sourceType: "file",
    path: "/ws/a.pptx",
    channel: "pptx",
    expected: "reload",
  },
  {
    name: "音视频：不显示",
    sourceType: "media",
    path: "/ws/a.mp4",
    channel: "media",
    expected: null,
  },
  {
    name: "代码评审：即使走文本通道也不显示",
    sourceType: "code-review",
    path: "/ws/a.ts",
    channel: "text",
    expected: null,
  },
  {
    name: "text 来源：内容随来源带入，不显示",
    sourceType: "text",
    path: "/ws/a.md",
    channel: "none",
    expected: null,
  },
  {
    name: "补丁：不显示",
    sourceType: "patch",
    path: "/ws/a.ts",
    channel: "none",
    expected: null,
  },
  {
    name: "多文件 diff：不显示",
    sourceType: "multi-file-diff",
    path: "/ws/a.ts",
    channel: "none",
    expected: null,
  },
  {
    name: "没有路径的来源：不显示",
    sourceType: "file",
    path: undefined,
    channel: "text",
    expected: null,
  },
  {
    name: "路径为空串：不显示",
    sourceType: "file",
    path: "",
    channel: "text",
    expected: null,
  },
  {
    name: "没有来源：不显示",
    sourceType: null,
    path: undefined,
    channel: "none",
    expected: null,
  },
];

for (const testCase of MODE_CASES) {
  test(`显示范围：${testCase.name}`, () => {
    assert.equal(
      resolvePreviewRefreshMode({
        sourceType: testCase.sourceType,
        path: testCase.path,
        channel: testCase.channel,
      }),
      testCase.expected,
    );
  });
}

test("预览通道：每类来源单独出现时映射到各自的通道，都没有时为 none", () => {
  const none = {
    textFile: false,
    image: false,
    pdf: false,
    office: false,
    pptx: false,
    media: false,
  };
  const channels: ReadonlyArray<[keyof typeof none, PreviewRefreshChannel]> = [
    ["textFile", "text"],
    ["image", "image"],
    ["pdf", "pdf"],
    ["office", "office"],
    ["pptx", "pptx"],
    ["media", "media"],
  ];

  assert.equal(resolvePreviewRefreshChannel(none), "none");
  for (const [flag, expected] of channels) {
    assert.equal(
      resolvePreviewRefreshChannel({ ...none, [flag]: true }),
      expected,
      `${flag} 应映射到 ${expected}`,
    );
  }
});

test("刷新键：同一文件在重复计算时保持一致", () => {
  const source = {
    path: "/ws/a.md",
    workspacePath: "/ws",
    workspaceIdentity: "local:ws",
    workspaceRemoteSessionId: "remote-1",
  };

  assert.equal(buildPreviewRefreshKey(source), buildPreviewRefreshKey({ ...source }));
});

test("刷新键：路径、工作区路径、工作区身份、远程会话任一不同都视为另一个文件", () => {
  const base = { path: "/ws/a.md", workspacePath: "/ws", workspaceIdentity: "id-1" };
  const keys = new Set([
    buildPreviewRefreshKey(base),
    buildPreviewRefreshKey({ ...base, path: "/ws/b.md" }),
    buildPreviewRefreshKey({ ...base, workspacePath: "/other" }),
    buildPreviewRefreshKey({ ...base, workspaceIdentity: "id-2" }),
    buildPreviewRefreshKey({ ...base, workspaceRemoteSessionId: "remote-1" }),
  ]);

  assert.equal(keys.size, 5);
});

test("刷新键：来源没有带工作区路径时使用面板的工作区路径", () => {
  assert.equal(
    buildPreviewRefreshKey({ path: "/ws/a.md" }, "/ws"),
    buildPreviewRefreshKey({ path: "/ws/a.md", workspacePath: "/ws" }),
  );
});

test("刷新键：字段值里含分隔符也不会和别的组合撞键", () => {
  assert.notEqual(
    buildPreviewRefreshKey({ path: "b", workspacePath: "a" }),
    buildPreviewRefreshKey({ path: "ab", workspacePath: "" }),
  );
});

test("刷新状态：新建时代数为 0，不在进行中", () => {
  const state = createPreviewRefreshState("a");

  assert.equal(state.generation, 0);
  assert.equal(isPreviewRefreshing(state), false);
});

test("刷新状态：点击一次代数加一并进入进行中", () => {
  const state = previewRefreshReducer(createPreviewRefreshState("a"), {
    type: "request",
    key: "a",
  });

  assert.equal(state.generation, 1);
  assert.equal(isPreviewRefreshing(state), true);
});

test("刷新状态：进行中再次点击无效，代数不变", () => {
  const started = previewRefreshReducer(createPreviewRefreshState("a"), {
    type: "request",
    key: "a",
  });
  const clickedAgain = previewRefreshReducer(started, { type: "request", key: "a" });

  assert.equal(clickedAgain.generation, 1);
  assert.equal(isPreviewRefreshing(clickedAgain), true);
});

test("刷新状态：读取结束后退出进行中，再点击代数继续加一", () => {
  let state = createPreviewRefreshState("a");
  state = previewRefreshReducer(state, { type: "request", key: "a" });
  state = previewRefreshReducer(state, { type: "settle", key: "a", generation: 1 });

  assert.equal(isPreviewRefreshing(state), false);
  assert.equal(state.generation, 1);

  state = previewRefreshReducer(state, { type: "request", key: "a" });

  assert.equal(state.generation, 2);
  assert.equal(isPreviewRefreshing(state), true);
});

test("刷新状态：迟到的旧代数结束通知不会结束新一轮刷新", () => {
  let state = createPreviewRefreshState("a");
  state = previewRefreshReducer(state, { type: "request", key: "a" });
  state = previewRefreshReducer(state, { type: "settle", key: "a", generation: 1 });
  state = previewRefreshReducer(state, { type: "request", key: "a" });
  state = previewRefreshReducer(state, { type: "settle", key: "a", generation: 1 });

  assert.equal(state.generation, 2);
  assert.equal(isPreviewRefreshing(state), true);
});

test("刷新状态：没有刷新键时点击无效", () => {
  const state = previewRefreshReducer(createPreviewRefreshState(null), {
    type: "request",
    key: null,
  });

  assert.equal(state.generation, 0);
  assert.equal(isPreviewRefreshing(state), false);
});

test("刷新状态：键不一致的点击与结束通知被忽略", () => {
  const started = previewRefreshReducer(createPreviewRefreshState("a"), {
    type: "request",
    key: "a",
  });

  const staleClick = previewRefreshReducer(started, { type: "request", key: "b" });
  const staleSettle = previewRefreshReducer(started, {
    type: "settle",
    key: "b",
    generation: 1,
  });

  assert.equal(staleClick, started);
  assert.equal(staleSettle, started);
  assert.equal(isPreviewRefreshing(started), true);
});

test("刷新状态：切换到别的文件再切回来，代数回到 0，第一次读取不是刷新读取", () => {
  let state = createPreviewRefreshState("a");
  state = previewRefreshReducer(state, { type: "request", key: "a" });
  state = previewRefreshReducer(state, { type: "settle", key: "a", generation: 1 });
  state = previewRefreshReducer(state, { type: "reset", key: "b" });

  assert.equal(state.key, "b");
  assert.equal(state.generation, 0);

  state = previewRefreshReducer(state, { type: "reset", key: "a" });

  assert.equal(state.key, "a");
  assert.equal(state.generation, 0);
  assert.equal(isPreviewRefreshing(state), false);
});

function createTextSlice(overrides: Partial<FileTextSlice> = {}): FileTextSlice {
  return {
    path: "/ws/a.md",
    content: "# 标题\n\n正文",
    offset: 0,
    bytesRead: 16,
    totalBytes: 16,
    truncated: false,
    isBinary: false,
    ...overrides,
  };
}

test("文本内容比较：全部字段相同视为没有变化", () => {
  assert.equal(isSameTextPreview(createTextSlice(), createTextSlice()), true);
});

test("文本内容比较：内容、大小、二进制标记任一变化都视为有变化", () => {
  const original = createTextSlice();

  assert.equal(
    isSameTextPreview(original, createTextSlice({ content: "# 标题\n\n新正文" })),
    false,
  );
  assert.equal(isSameTextPreview(original, createTextSlice({ totalBytes: 17 })), false);
  assert.equal(isSameTextPreview(original, createTextSlice({ bytesRead: 17 })), false);
  assert.equal(isSameTextPreview(original, createTextSlice({ isBinary: true })), false);
  assert.equal(isSameTextPreview(original, createTextSlice({ truncated: true })), false);
  assert.equal(isSameTextPreview(original, createTextSlice({ path: "/ws/b.md" })), false);
});

test("文本内容比较：两边都为空视为没有变化，只有一边为空视为有变化", () => {
  assert.equal(isSameTextPreview(null, null), true);
  assert.equal(isSameTextPreview(null, createTextSlice()), false);
  assert.equal(isSameTextPreview(createTextSlice(), null), false);
});

function createMediaPreview(overrides: Partial<FileMediaPreview> = {}): FileMediaPreview {
  return {
    path: "/ws/a.png",
    mediaType: "image/png",
    dataBase64: "AAAA",
    totalBytes: 3,
    ...overrides,
  };
}

test("图片内容比较：数据、类型、大小任一变化都视为有变化", () => {
  const original = createMediaPreview();

  assert.equal(isSameMediaPreview(original, createMediaPreview()), true);
  assert.equal(isSameMediaPreview(original, createMediaPreview({ dataBase64: "AAAB" })), false);
  assert.equal(
    isSameMediaPreview(original, createMediaPreview({ mediaType: "image/jpeg" })),
    false,
  );
  assert.equal(isSameMediaPreview(original, createMediaPreview({ totalBytes: 4 })), false);
  assert.equal(isSameMediaPreview(null, null), true);
  assert.equal(isSameMediaPreview(null, original), false);
});

test("旋转保持：读取很快结束时补足到最短时长", () => {
  assert.equal(PREVIEW_REFRESH_MIN_SPIN_MS, 500);
  assert.equal(remainingSpinHoldMs(1_000, 1_100), 400);
  assert.equal(remainingSpinHoldMs(1_000, 1_000), 500);
});

test("旋转保持：已经超过最短时长不再等待", () => {
  assert.equal(remainingSpinHoldMs(1_000, 1_500), 0);
  assert.equal(remainingSpinHoldMs(1_000, 9_000), 0);
});

test("旋转保持：系统时钟倒退时最多等待最短时长", () => {
  assert.equal(remainingSpinHoldMs(1_000, 400), 500);
});
