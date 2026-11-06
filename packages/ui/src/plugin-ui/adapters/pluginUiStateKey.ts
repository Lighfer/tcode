/** 插件只接收稳定的不透明恢复键，不下发工作区路径或会话身份组成的原页面键。 */
export async function pluginUiStateKey(surfaceKey: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(surfaceKey));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
