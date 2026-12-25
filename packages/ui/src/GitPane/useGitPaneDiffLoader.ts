import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { GitChangeSourceId, GitDiffResult } from "@tcode/shared";
import type { GitPaneFileChange } from "@/hooks/useGitRepository.js";
import {
  pruneGitPaneExpandedPaths,
  startGitPaneDiffLoad,
  type GitDiffLoadState,
} from "./diffLoadState.js";

const EMPTY_EXPANDED_PATHS: ReadonlySet<string> = new Set();

export interface GitPaneDiffLogger {
  debug(message: string, fields?: Record<string, unknown>): void;
  warn(message: string, fields?: Record<string, unknown>): void;
}

export interface GitPaneDiffLoaderOptions {
  workspacePath: string;
  revision: number;
  sourceId: GitChangeSourceId;
  changes: readonly GitPaneFileChange[];
  findQuery: string;
  getDiff: (request: {
    workspacePath: string;
    path: string;
    sourceId: GitChangeSourceId;
  }) => Promise<GitDiffResult>;
  logger: GitPaneDiffLogger;
}

export interface GitPaneDiffLoader {
  expandedPaths: ReadonlySet<string>;
  setExpandedPaths: React.Dispatch<React.SetStateAction<ReadonlySet<string>>>;
  diffStateByKey: Record<string, GitDiffLoadState>;
  loadDiffForChange(change: GitPaneFileChange, sourceId: GitChangeSourceId): void;
}

/**
 * 管理 GitPane 的展开集合与 diff 延迟加载。
 *
 * 自动加载 effect 只依赖稳定回调、列表与展开集合：缓存状态通过 ref 读取，
 * 因此单次失败写回不会改变回调身份并再次触发自动加载；刷新换代后缓存清空，
 * 展开状态或查找条件变化时才会重新读取。
 */
export function useGitPaneDiffLoader(options: GitPaneDiffLoaderOptions): GitPaneDiffLoader {
  const { workspacePath, revision, sourceId, changes, findQuery, getDiff, logger } = options;
  const [expandedPaths, setExpandedPaths] = useState<ReadonlySet<string>>(EMPTY_EXPANDED_PATHS);
  const [diffStateByKey, setDiffStateByKey] = useState<Record<string, GitDiffLoadState>>({});
  const diffStateByKeyRef = useRef<Record<string, GitDiffLoadState>>({});
  const diffGenerationRef = useRef(0);
  const pendingDiffKeysRef = useRef(new Set<string>());

  useEffect(() => {
    diffGenerationRef.current += 1;
    pendingDiffKeysRef.current.clear();
    diffStateByKeyRef.current = {};
    setDiffStateByKey({});
  }, [revision, workspacePath]);

  useEffect(() => {
    // 刷新后消失的文件从集合中移除；仍存在的文件保持展开。
    setExpandedPaths((current) => pruneGitPaneExpandedPaths(current, changes));
  }, [changes]);

  const updateDiffStateByKey = useCallback(
    (updater: (current: Record<string, GitDiffLoadState>) => Record<string, GitDiffLoadState>) => {
      setDiffStateByKey((current) => updater(current));
    },
    [],
  );

  useLayoutEffect(() => {
    // 只在提交后同步 ref，避免在 React 更新函数中写副作用导致并发渲染/StrictMode 偏离。
    diffStateByKeyRef.current = diffStateByKey;
  }, [diffStateByKey]);

  const loadDiffForChange = useCallback(
    (change: GitPaneFileChange, changeSourceId: GitChangeSourceId) => {
      startGitPaneDiffLoad({
        change,
        sourceId: changeSourceId,
        pendingDiffKeys: pendingDiffKeysRef.current,
        diffStateByKey: diffStateByKeyRef.current,
        setDiffStateByKey: updateDiffStateByKey,
        diffGenerationRef,
        getDiff,
        logger,
        workspacePath,
      });
    },
    [getDiff, logger, updateDiffStateByKey, workspacePath],
  );

  useEffect(() => {
    // 刷新清空 diff 缓存后，已展开的文件需要重新加载；已有缓存的由 startGitPaneDiffLoad 跳过。
    for (const change of changes) {
      if (expandedPaths.has(change.path)) {
        loadDiffForChange(change, sourceId);
      }
    }
  }, [changes, expandedPaths, loadDiffForChange, revision, sourceId]);

  useEffect(() => {
    if (!findQuery) return;
    // 文件变更查找需要命中折叠文件里的内容：先把当前来源的 diff 补齐，再计算全局命中。
    for (const change of changes) {
      loadDiffForChange(change, sourceId);
    }
  }, [changes, findQuery, loadDiffForChange, revision, sourceId]);

  return { expandedPaths, setExpandedPaths, diffStateByKey, loadDiffForChange };
}
