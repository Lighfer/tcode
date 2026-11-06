import { CoreErrorType, createCoreError, type TurnId } from "@tcode/contracts";
import type { ActiveTurnKind } from "../types.js";
/** 已有轮次阻止新的执行准入，保留两个轮次ID供现有错误投影定位。 */
export function createTurnInProgressError(
  kind: ActiveTurnKind,
  activeTurnId: TurnId,
  nextTurnId: TurnId,
): Error {
  return createCoreError(
    CoreErrorType.TurnInProgress,
    `Cannot start ${kind} turn while another turn is active`,
    { context: { activeTurnId, nextTurnId }, recoverable: true },
  );
}
