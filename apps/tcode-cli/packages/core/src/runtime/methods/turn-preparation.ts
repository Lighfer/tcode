import type { LocalTtftDetail } from "@tcode/contracts";
/** 阶段到准备统计的映射只读共享，避免每轮分配相同字典；计时与状态仍由回合拥有。 */
const PREPARATION_STAGES: Readonly<Partial<Record<string, LocalTtftDetail["stage"]>>> = {
  context_initialization: "context",
  session_start_hooks: "hooks",
  user_prompt_hooks: "hooks",
  session_persistence: "persistence",
  turn_started_event: "persistence",
  target_accounting: "persistence",
};
export function readTurnPreparationStage(phase: string): LocalTtftDetail["stage"] | undefined {
  return PREPARATION_STAGES[phase];
}
