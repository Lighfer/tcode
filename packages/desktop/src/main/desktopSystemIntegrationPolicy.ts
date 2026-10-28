/** 独立 userData 不会隔离操作系统注册；测试须在任何注册写入前显式关闭。 */
export function isDesktopSystemIntegrationEnabled(
  env: Readonly<NodeJS.ProcessEnv> = process.env,
): boolean {
  return env.TCODE_SKIP_SYSTEM_INTEGRATION !== "1";
}
