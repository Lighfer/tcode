import type { GitChangeSourceId, GitDiffResult } from "@tcode/shared";
import type { GitPaneFileChange } from "@/hooks/useGitRepository.js";
import { getDiffCacheKey, getErrorMessage } from "./helpers.js";

export interface GitDiffLoadState {
  loading: boolean;
  diff: GitDiffResult | null;
  failed?: boolean;
}

/** 返回新的展开路径集合；目标状态未变化时返回原集合，避免无意义重渲染。 */
export function toggleGitPaneExpandedPath(
  current: ReadonlySet<string>,
  path: string,
  open: boolean,
): ReadonlySet<string> {
  if (current.has(path) === open) return current;
  const next = new Set(current);
  if (open) next.add(path);
  else next.delete(path);
  return next;
}

/** 刷新后移除已不存在的路径；仍存在的文件保持展开，无变化时返回原集合。 */
export function pruneGitPaneExpandedPaths(
  current: ReadonlySet<string>,
  changes: readonly Pick<GitPaneFileChange, "path">[],
): ReadonlySet<string> {
  if (current.size === 0) return current;
  const present = new Set(changes.map((change) => change.path));
  const next = new Set([...current].filter((path) => present.has(path)));
  return next.size === current.size ? current : next;
}

/**
 * 启动单个文件 diff 的延迟加载：同一缓存键在飞或已有结果时不重复请求；
 * 响应与错误仅在发起时的 generation 仍有效时写回，避免刷新后旧结果覆盖新列表。
 */
export function startGitPaneDiffLoad(input: {
  change: GitPaneFileChange;
  sourceId: GitChangeSourceId;
  pendingDiffKeys: Set<string>;
  diffStateByKey: Record<string, GitDiffLoadState>;
  setDiffStateByKey: (
    updater: (current: Record<string, GitDiffLoadState>) => Record<string, GitDiffLoadState>,
  ) => void;
  diffGenerationRef: { current: number };
  getDiff: (request: {
    workspacePath: string;
    path: string;
    sourceId: GitChangeSourceId;
  }) => Promise<GitDiffResult>;
  logger: {
    debug(message: string, fields?: Record<string, unknown>): void;
    warn(message: string, fields?: Record<string, unknown>): void;
  };
  workspacePath: string;
}): void {
  const { change, sourceId, pendingDiffKeys, diffStateByKey, setDiffStateByKey } = input;
  if (sourceId === "last-turn" || change.diff) return;
  const cacheKey = getDiffCacheKey(sourceId, change.path);
  const cachedState = diffStateByKey[cacheKey];
  if (pendingDiffKeys.has(cacheKey) || (cachedState?.diff && !cachedState.failed)) return;

  pendingDiffKeys.add(cacheKey);
  setDiffStateByKey((current) => {
    const previous = current[cacheKey];
    return {
      ...current,
      [cacheKey]: {
        loading: true,
        diff: previous?.failed ? null : (previous?.diff ?? null),
      },
    };
  });

  const generation = input.diffGenerationRef.current;
  void input
    .getDiff({ workspacePath: input.workspacePath, path: change.path, sourceId })
    .then((diff) => {
      if (input.diffGenerationRef.current !== generation) return;
      input.logger.debug("[GitPane] diff 已加载", {
        workspacePath: input.workspacePath,
        sourceId,
        path: change.path,
        availability: diff.availability,
        beforeChars: diff.beforeContent?.length ?? 0,
        afterChars: diff.afterContent?.length ?? 0,
      });
      setDiffStateByKey((current) => ({
        ...current,
        [cacheKey]: { failed: false, loading: false, diff },
      }));
    })
    .catch((error: unknown) => {
      if (input.diffGenerationRef.current !== generation) return;
      const message = getErrorMessage(error);
      input.logger.warn("[GitPane] 读取文件 diff 失败", {
        workspacePath: input.workspacePath,
        sourceId,
        path: change.path,
        error: message,
      });
      setDiffStateByKey((current) => ({
        ...current,
        [cacheKey]: {
          failed: true,
          loading: false,
          diff: {
            path: change.path,
            availability: "unavailable",
            patch: null,
            beforeContent: null,
            afterContent: null,
            summary: message,
          },
        },
      }));
    })
    .finally(() => {
      // 刷新换代后 pending 集合可能已有新一代同键请求，旧请求收口不得删掉新标记。
      if (input.diffGenerationRef.current === generation) pendingDiffKeys.delete(cacheKey);
    });
}
