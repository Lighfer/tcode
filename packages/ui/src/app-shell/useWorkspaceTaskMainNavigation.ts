import { useLayoutEffect, useRef } from "react";
import { useTCodeSessionStore } from "@/store/tcodeSessionStore.js";

export function useWorkspaceTaskMainNavigation({
  workspacePath,
  workspaceIdentity,
  draftFocusVersion,
  onNavigateToTask,
}: {
  workspacePath: string;
  workspaceIdentity?: string;
  draftFocusVersion: number;
  onNavigateToTask: () => void;
}) {
  const workspaceKey = workspaceIdentity?.trim() || workspacePath;
  const timelineBottomRequestVersion = useTCodeSessionStore(
    (state) =>
      state.getWorkspaceState(workspacePath, workspaceIdentity).timelineBottomRequestVersion,
  );
  const navigationEntry = useTCodeSessionStore(
    (state) => state.taskNavHistory.entries[state.taskNavHistory.cursor],
  );
  const previousRef = useRef({ workspaceKey, draftFocusVersion, timelineBottomRequestVersion });

  useLayoutEffect(() => {
    const previous = previousRef.current;
    previousRef.current = { workspaceKey, draftFocusVersion, timelineBottomRequestVersion };
    // 不同身份的版本号不可比较；历史回放已指定主视图时，尊重既有导航目标。
    const workspaceChanged = previous.workspaceKey !== workspaceKey;
    const restoresOtherMainView =
      navigationEntry &&
      navigationEntry.kind !== "task" &&
      (navigationEntry.workspaceIdentity?.trim() || navigationEntry.workspacePath) === workspaceKey;
    const requested = workspaceChanged
      ? !restoresOtherMainView
      : previous.draftFocusVersion !== draftFocusVersion ||
        previous.timelineBottomRequestVersion !== timelineBottomRequestVersion;
    if (requested) {
      // Root 已进入草稿或定位分享，但 App 的独立主视图仍可能停在自动化或市场。
      // 只消费既有显式导航版本，避免消息更新和草稿预热把后台会话抢到前台。
      onNavigateToTask();
    }
  }, [
    workspaceKey,
    draftFocusVersion,
    timelineBottomRequestVersion,
    navigationEntry,
    onNavigateToTask,
  ]);
}
