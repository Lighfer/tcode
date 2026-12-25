export interface ComposerDraftRestoreSnapshot {
  contentRevision: number;
  scopeToken: number;
}

export type ComposerDraftRestoreDecision = "apply" | "skip-edited" | "stale";

/**
 * 判断下一动画帧的草稿恢复是否仍然有效。
 * scope token 每次调度或失效递增，覆盖切换会话及 A→B→A；正文修订号由真实编辑推进，
 * 防止用户刚输入的内容被晚到的旧草稿或空草稿覆盖。
 */
export function resolveComposerDraftRestoreDecision(params: {
  scheduled: ComposerDraftRestoreSnapshot;
  current: ComposerDraftRestoreSnapshot;
}): ComposerDraftRestoreDecision {
  if (params.scheduled.scopeToken !== params.current.scopeToken) return "stale";
  if (params.scheduled.contentRevision !== params.current.contentRevision) return "skip-edited";
  return "apply";
}
