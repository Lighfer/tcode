interface FileChangeFindTarget {
  path: string;
  content: string | null | undefined;
}

interface FileChangeFindMatch {
  path: string;
  globalIndex: number;
  matchIndexInFile: number;
}

interface FileChangeFindState {
  activeMatch: FileChangeFindMatch | null;
  currentIndex: number;
  total: number;
}

const matchCountCache = new WeakMap<object, Map<string, number>>();

function normalizeFileChangeFindQuery(query: string): string {
  return query.trim().toLocaleLowerCase();
}

function countMatches(text: string, normalizedQuery: string): number {
  if (!normalizedQuery) {
    return 0;
  }

  const normalizedText = text.toLocaleLowerCase();
  let count = 0;
  let searchStart = 0;

  while (searchStart < normalizedText.length) {
    const matchIndex = normalizedText.indexOf(normalizedQuery, searchStart);
    if (matchIndex === -1) {
      break;
    }

    count += 1;
    searchStart = matchIndex + normalizedQuery.length;
  }

  return count;
}

function getCachedMatchCount(target: FileChangeFindTarget, normalizedQuery: string): number {
  if (!target.content) return 0;
  let cachedForTarget = matchCountCache.get(target);
  const cachedCount = cachedForTarget?.get(normalizedQuery);
  if (cachedCount !== undefined) return cachedCount;
  const count = countMatches(target.content, normalizedQuery);
  if (!cachedForTarget) {
    cachedForTarget = new Map();
    matchCountCache.set(target, cachedForTarget);
  }
  cachedForTarget.set(normalizedQuery, count);
  return count;
}

export function getFileChangeFindState(
  targets: readonly FileChangeFindTarget[],
  query: string,
  preferredIndex: number,
): FileChangeFindState {
  const normalizedQuery = normalizeFileChangeFindQuery(query);
  let total = 0;
  let firstMatchPath: string | null = null;
  let preferredMatch: { path: string; matchIndexInFile: number } | null = null;

  if (normalizedQuery) {
    for (const target of targets) {
      // 未变化的 target 对象复用已缓存的匹配数，避免每个 diff 返回后对所有文件重复转小写和扫描。
      const matchCount = getCachedMatchCount(target, normalizedQuery);
      if (matchCount === 0) continue;
      firstMatchPath ??= target.path;
      if (preferredIndex >= total && preferredIndex < total + matchCount) {
        preferredMatch = {
          path: target.path,
          matchIndexInFile: preferredIndex - total,
        };
      }
      total += matchCount;
    }
  }

  const currentIndex =
    total === 0 ? -1 : preferredIndex >= 0 && preferredIndex < total ? preferredIndex : 0;
  const activeMatch =
    currentIndex < 0
      ? null
      : currentIndex === 0 && firstMatchPath
        ? { path: firstMatchPath, globalIndex: 0, matchIndexInFile: 0 }
        : preferredMatch
          ? {
              path: preferredMatch.path,
              globalIndex: currentIndex,
              matchIndexInFile: preferredMatch.matchIndexInFile,
            }
          : null;

  return {
    activeMatch,
    currentIndex,
    total,
  };
}
