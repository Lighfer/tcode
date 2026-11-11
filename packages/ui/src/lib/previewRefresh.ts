import type { FileMediaPreview, FileTextSlice } from "@tcode/shared";
import type { CodeViewerSource } from "@/lib/codeViewer.js";

/**
 * 文件预览刷新的纯逻辑：显示范围、刷新代数状态机、内容比较与旋转保持时长。
 * 规则与事件顺序见 previewPaneRefresh.spec.md。本文件不依赖 React 与 DOM，便于单元测试。
 */

/** PreviewPane 为当前来源解析出的预览通道。刷新入口按通道判断，不再按来源类型重复推断。 */
export type PreviewRefreshChannel = "text" | "image" | "pdf" | "office" | "pptx" | "media" | "none";

/**
 * - silent：旧内容保持显示，读完且内容有变化才一次性替换，并尽量保持滚动位置。
 * - reload：沿用现有读取路径，会短暂显示读取中，位置不保证。
 */
export type PreviewRefreshMode = "silent" | "reload";

/** 读取很快结束时，按钮仍至少旋转这么久，文件没有变化时用户也能看到刷新发生过。 */
export const PREVIEW_REFRESH_MIN_SPIN_MS = 500;

/**
 * 按 PreviewPane 已经解析出的各类预览来源决定刷新通道。
 * PreviewPane 里这些来源互斥（文本来源已排除其余几类），这里的先后顺序只是让分支清晰。
 */
export function resolvePreviewRefreshChannel(resolved: {
  textFile: boolean;
  image: boolean;
  pdf: boolean;
  office: boolean;
  pptx: boolean;
  media: boolean;
}): PreviewRefreshChannel {
  if (resolved.textFile) return "text";
  if (resolved.image) return "image";
  if (resolved.pdf) return "pdf";
  if (resolved.office) return "office";
  if (resolved.pptx) return "pptx";
  if (resolved.media) return "media";
  return "none";
}

/**
 * 判断当前预览是否提供刷新，以及用哪种方式刷新；返回 null 表示不显示刷新按钮。
 *
 * 只有按路径读取磁盘的预览才能刷新：没有路径无处可读；音视频由播放器管理缓冲；
 * 补丁、多文件 diff、代码评审与 `text` 来源的内容由来源本身携带，刷新读盘会改变语义。
 */
export function resolvePreviewRefreshMode(input: {
  sourceType: CodeViewerSource["type"] | null;
  path: string | undefined;
  channel: PreviewRefreshChannel;
}): PreviewRefreshMode | null {
  if (!input.path) {
    return null;
  }

  switch (input.channel) {
    case "text":
      // code-review 与 file 共用文本读取通道，但展示内容由评审锚点决定，不提供刷新。
      return input.sourceType === "file" ? "silent" : null;
    case "image":
      return "silent";
    case "pdf":
    case "office":
    case "pptx":
      return "reload";
    case "media":
    case "none":
      return null;
  }
}

/**
 * 生成刷新键：同一个键代表“同一个文件”，刷新代数只在键不变时延续。
 * 工作区身份、远程会话、工作区路径和文件路径缺一不可，否则不同工作区里的同名路径会共用代数。
 */
export function buildPreviewRefreshKey(
  source: {
    path: string;
    workspacePath?: string;
    workspaceIdentity?: string;
    workspaceRemoteSessionId?: string;
  },
  fallbackWorkspacePath?: string,
): string {
  // 用 JSON 数组而不是拼接字符串，字段值里出现分隔符也不会和别的组合撞键。
  return JSON.stringify([
    source.workspaceIdentity ?? "",
    source.workspaceRemoteSessionId ?? "",
    source.workspacePath ?? fallbackWorkspacePath ?? "",
    source.path,
  ]);
}

interface PreviewRefreshState {
  /** 当前预览目标的刷新键；null 表示该预览不提供刷新。 */
  key: string | null;
  /** 0 表示首次打开或刚切换了文件，大于 0 表示用户在同一文件上点击刷新的次数。 */
  generation: number;
  /** 已经读取结束的最大代数；generation 大于它就是进行中。 */
  settledGeneration: number;
}

type PreviewRefreshAction =
  | { type: "reset"; key: string | null }
  | { type: "request"; key: string | null }
  | { type: "settle"; key: string | null; generation: number };

export function createPreviewRefreshState(key: string | null): PreviewRefreshState {
  return { key, generation: 0, settledGeneration: 0 };
}

export function isPreviewRefreshing(state: PreviewRefreshState): boolean {
  return state.generation > state.settledGeneration;
}

/**
 * 刷新代数状态机。
 *
 * - reset：切换了预览目标，代数归零。
 * - request：用户点击刷新；没有刷新键、键已过期或上一次读取未结束时无效。
 * - settle：某一代的读取结束；键已过期时无效，且不会越过当前代数。
 */
export function previewRefreshReducer(
  state: PreviewRefreshState,
  action: PreviewRefreshAction,
): PreviewRefreshState {
  switch (action.type) {
    case "reset":
      return action.key === state.key && state.generation === 0
        ? state
        : createPreviewRefreshState(action.key);
    case "request":
      if (action.key === null || action.key !== state.key || isPreviewRefreshing(state)) {
        return state;
      }
      return { ...state, generation: state.generation + 1 };
    case "settle": {
      if (action.key !== state.key) {
        return state;
      }
      const settledGeneration = Math.max(
        state.settledGeneration,
        Math.min(action.generation, state.generation),
      );
      return settledGeneration === state.settledGeneration
        ? state
        : { ...state, settledGeneration };
    }
  }
}

/** 文本读取结果是否没有变化；没有变化时不替换状态，避免重新渲染和丢失滚动位置。 */
export function isSameTextPreview(a: FileTextSlice | null, b: FileTextSlice | null): boolean {
  if (a === b) {
    return true;
  }
  if (!a || !b) {
    return false;
  }
  return (
    a.path === b.path &&
    a.content === b.content &&
    a.offset === b.offset &&
    a.bytesRead === b.bytesRead &&
    a.totalBytes === b.totalBytes &&
    a.truncated === b.truncated &&
    a.isBinary === b.isBinary
  );
}

/** 图片读取结果是否没有变化；没有变化时不替换，图片的缩放与平移也就不会被重置。 */
export function isSameMediaPreview(
  a: FileMediaPreview | null,
  b: FileMediaPreview | null,
): boolean {
  if (a === b) {
    return true;
  }
  if (!a || !b) {
    return false;
  }
  return (
    a.path === b.path &&
    a.mediaType === b.mediaType &&
    a.totalBytes === b.totalBytes &&
    a.dataBase64 === b.dataBase64
  );
}

/**
 * 读取结束后，按钮还需要继续旋转多久（毫秒）。
 * 系统时钟倒退时最多等待 minimumMs，不会出现比最短时长更长的等待。
 */
export function remainingSpinHoldMs(
  startedAt: number,
  now: number,
  minimumMs: number = PREVIEW_REFRESH_MIN_SPIN_MS,
): number {
  return Math.min(minimumMs, Math.max(0, minimumMs - (now - startedAt)));
}
