import type { RowActions } from "@tcode/shared/tcode-protocol-v4";

type RowActionEntry = readonly [key: keyof RowActions, value: RowActions[keyof RowActions]];
type RowActionGroup = readonly RowActionEntry[];
export type RowActionGroups = readonly [RowActionGroup] | readonly [RowActionGroup, RowActionGroup];

export const TURN_HEADER_ACTION_GROUPS: RowActionGroups = [[["canRewindFiles", true]]];
export const USER_INPUT_ACTION_GROUPS: RowActionGroups = [
  [
    ["canEdit", true],
    ["editDisposition", "rewind"],
  ],
];
/** 开关顺序：canRetry、canFork。 */
export const ASSISTANT_TEXT_ACTION_GROUPS: RowActionGroups = [
  [["canRetry", true]],
  [["canFork", true]],
];
export const ROW_ACTIONS_UNCHANGED = Symbol("rowActionsUnchanged");

/** 按分组开关算出一行的新 actions；能证明未变化时直接返回 ROW_ACTIONS_UNCHANGED，零分配。 */
export function nextRowActions(
  actions: RowActions | undefined,
  groups: RowActionGroups,
  firstOn: boolean,
  secondOn = false,
): RowActions | undefined | typeof ROW_ACTIONS_UNCHANGED {
  const anyOn = firstOn || (groups.length > 1 && secondOn);
  if (actions === undefined) {
    if (!anyOn) return ROW_ACTIONS_UNCHANGED;
  } else if (anyOn && groupsAlreadyApplied(actions, groups, firstOn, secondOn)) {
    return ROW_ACTIONS_UNCHANGED;
  }
  const next: Record<string, unknown> = { ...actions };
  for (let index = 0; index < groups.length; index += 1) {
    const on = index === 0 ? firstOn : secondOn;
    for (const [key, value] of groups[index]!) {
      if (on) next[key] = value;
      else delete next[key];
    }
  }
  const result = Object.keys(next).length > 0 ? (next as RowActions) : undefined;
  return JSON.stringify(result) === JSON.stringify(actions) ? ROW_ACTIONS_UNCHANGED : result;
}

function groupsAlreadyApplied(
  actions: RowActions,
  groups: RowActionGroups,
  firstOn: boolean,
  secondOn: boolean,
): boolean {
  for (let index = 0; index < groups.length; index += 1) {
    const on = index === 0 ? firstOn : secondOn;
    for (const [key, value] of groups[index]!) {
      if (
        on ? !Object.hasOwn(actions, key) || actions[key] !== value : Object.hasOwn(actions, key)
      ) {
        return false;
      }
    }
  }
  return true;
}
