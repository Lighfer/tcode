/** 已批准的Bash脚本复用当前会话及初始工作区事实；执行cwd变化不会改写项目变量。 */
export function createBashSessionEnv(context: {
  sessionId: string;
  workspaceRoot: string;
}): Record<string, string> {
  return {
    CLAUDE_CODE_SESSION_ID: context.sessionId,
    CLAUDE_PROJECT_DIR: context.workspaceRoot,
    CLAUDE_SESSION_ID: context.sessionId,
    TCODE_PROJECT_DIR: context.workspaceRoot,
    TCODE_SESSION_ID: context.sessionId,
  };
}
