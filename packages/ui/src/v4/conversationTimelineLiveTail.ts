import type { ConversationTurnRenderUnitsPartition } from "./conversationTurnRenderUnitSelector.js";
import type { ConversationTurnRenderUnit } from "@/v4/conversationTurnRenderUnits.js";

interface ConversationTimelineLiveTailSplit {
  virtualizedUnits: readonly ConversationTurnRenderUnit[];
  liveUnit: ConversationTurnRenderUnit | null;
  liveUnitIndex: number | null;
}

/**
 * running turn 继续放在绝对定位虚拟行里时，正文 DOM 会先长高，
 * ResizeObserver 下一帧才回填 totalSize/scrollTop，导致轮尾 ChatLoading 来回跳。
 * 只把真正的最后一个 running unit 拆成 normal-flow live tail；历史或陈旧 running
 * 行仍归虚拟列表，避免扩大常驻 DOM。
 */
export function splitConversationTimelineLiveTail(
  units: readonly ConversationTurnRenderUnit[] | ConversationTurnRenderUnitsPartition,
): ConversationTimelineLiveTailSplit {
  // 保留原数组调用；时间线用分区，使常见单尾轮场景直接复用历史引用。
  const { history, tail } = "history" in units ? units : { history: units, tail: [] };
  const liveUnit = tail.at(-1) ?? history.at(-1);
  if (!liveUnit?.isRunning)
    return {
      virtualizedUnits: tail.length === 0 ? history : [...history, ...tail],
      liveUnit: null,
      liveUnitIndex: null,
    };
  return {
    virtualizedUnits:
      tail.length === 0
        ? history.slice(0, -1)
        : tail.length === 1
          ? history
          : [...history, ...tail.slice(0, -1)],
    liveUnit,
    liveUnitIndex: history.length + tail.length - 1,
  };
}
