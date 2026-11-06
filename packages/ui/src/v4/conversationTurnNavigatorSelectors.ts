import type { ConversationTurnRenderUnit } from "./conversationTurnRenderUnits.js";
import {
  sameItems,
  type ConversationTurnRenderUnitsPartition,
} from "./conversationTurnRenderUnitSelector.js";
import {
  buildConversationTurnNavigatorItems,
  type BuildConversationTurnNavigatorItemsOptions,
  type ConversationTurnNavigatorItem,
} from "./conversationTurnNavigatorHelpers.js";

function collectRealUserQueryRowIds(units: readonly ConversationTurnRenderUnit[]): number[] {
  const rowIds: number[] = [];
  for (const unit of units) {
    for (const row of unit.visibleUserInputs) {
      if (row.origin === "realUser") rowIds.push(row.rowId);
    }
  }
  return rowIds;
}

/**
 * 目录成员未变时保持身份；正文 token/时钟不能让 DOM 锚点登记跟着全量重建。
 * 输入按「历史 + 尾轮」分区（conversationStreamingHistory.spec.md）：历史段引用不变且
 * 尾轮成员不变时直接复用，流式帧只收集尾轮；历史段变化时才整窗比较成员。
 */
export function createConversationTurnNavigatorQueryRowIdsSelector() {
  let previous: ReadonlySet<number> = new Set<number>();
  let previousHistory: readonly ConversationTurnRenderUnit[] | null = null;
  let previousTailRowIds: number[] = [];
  return (units: ConversationTurnRenderUnitsPartition): ReadonlySet<number> => {
    const tailRowIds = collectRealUserQueryRowIds(units.tail);
    if (previousHistory === units.history && sameItems(previousTailRowIds, tailRowIds)) {
      return previous;
    }
    previousHistory = units.history;
    previousTailRowIds = tailRowIds;
    const next = new Set([...collectRealUserQueryRowIds(units.history), ...tailRowIds]);
    if (next.size !== previous.size || [...next].some((rowId) => !previous.has(rowId))) {
      previous = next;
    }
    return previous;
  };
}

/**
 * 缓存只覆盖当前目录；未变历史轮不应因尾轮 token 或时钟重新扫描正文。
 * 输入按「历史 + 尾轮」分区：历史段条目按 history 引用缓存，每帧只为尾轮重建条目，
 * 尾轮条目值未变时直接返回上一份目录（预览最多 220 字，超过后流式正文不再改变条目）。
 */
export function createConversationTurnNavigatorItemsSelector() {
  type UnitCache = Map<
    string,
    { unit: ConversationTurnRenderUnit; index: number; items: ConversationTurnNavigatorItem[] }
  >;
  let historyCache: UnitCache = new Map();
  let tailCache: UnitCache = new Map();
  let previousOptions: BuildConversationTurnNavigatorItemsOptions | undefined;
  let history: {
    units: readonly ConversationTurnRenderUnit[];
    items: ConversationTurnNavigatorItem[];
  } | null = null;
  let previousTailItems: ConversationTurnNavigatorItem[] = [];
  let previousItems: ConversationTurnNavigatorItem[] = [];

  const selectUnitItems = (
    units: readonly ConversationTurnRenderUnit[],
    indexOffset: number,
    options: BuildConversationTurnNavigatorItemsOptions,
    lookup: (key: string) => ReturnType<UnitCache["get"]>,
    next: UnitCache,
  ) =>
    units.flatMap((unit, offset) => {
      const index = indexOffset + offset;
      const cached = lookup(unit.key);
      if (cached?.unit === unit && cached.index === index) {
        next.set(unit.key, cached);
        return cached.items;
      }
      const built = buildConversationTurnNavigatorItems([unit], options).map((item) => ({
        ...item,
        unitIndex: index,
      }));
      // running 时钟或不可见正文尾部变化，未必改变目录实际展示值。
      const stable = built.map((item, i) => {
        const old = cached?.items[i];
        return old &&
          Object.keys(item).every(
            (key) => item[key as keyof typeof item] === old[key as keyof typeof item],
          )
          ? old
          : item;
      });
      next.set(unit.key, { unit, index, items: stable });
      return stable;
    });

  return (
    units: ConversationTurnRenderUnitsPartition,
    options: BuildConversationTurnNavigatorItemsOptions,
  ) => {
    if (
      !previousOptions ||
      Object.keys({ ...previousOptions, ...options }).some(
        (key) =>
          options[key as keyof typeof options] !== previousOptions?.[key as keyof typeof options],
      )
    ) {
      historyCache.clear();
      tailCache.clear();
      history = null;
    }
    previousOptions = options;
    const previousHistoryCache = historyCache;
    const previousTailCache = tailCache;
    let historyChanged = false;
    if (history?.units !== units.history) {
      historyCache = new Map();
      history = {
        units: units.history,
        items: selectUnitItems(
          units.history,
          0,
          options,
          (key) => previousHistoryCache.get(key) ?? previousTailCache.get(key),
          historyCache,
        ),
      };
      historyChanged = true;
    }
    tailCache = new Map();
    const tailItems = selectUnitItems(
      units.tail,
      units.history.length,
      options,
      (key) => previousTailCache.get(key) ?? previousHistoryCache.get(key),
      tailCache,
    );
    if (!historyChanged && sameItems(tailItems, previousTailItems)) {
      return previousItems;
    }
    previousTailItems = tailItems;
    const items = [...history.items, ...tailItems];
    if (sameItems(items, previousItems)) return previousItems;
    previousItems = items;
    return items;
  };
}
