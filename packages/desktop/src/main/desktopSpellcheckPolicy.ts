import type { Session } from "electron";

type SpellcheckTarget = Pick<Session, "setSpellCheckerEnabled" | "setSpellCheckerLanguages">;

interface SessionCreatedEmitter {
  on(event: "session-created", listener: (session: SpellcheckTarget) => void): unknown;
}

/**
 * Windows/Linux 下 Chromium 在 Session 创建之后才为默认语言（`en-US`）从公网 CDN 下载 hunspell 词典，
 * 与「运行时不主动外联」的边界冲突。`setSpellCheckerEnabled(false)` 不会取消这次下载，
 * 只有在下载发起之前让词典语言列表为空，才不会发出请求。
 */
function disableSpellcheck(target: SpellcheckTarget): void {
  target.setSpellCheckerLanguages([]);
  target.setSpellCheckerEnabled(false);
}

/**
 * 在每个 Session 创建的同一同步时刻关闭拼写检查，覆盖默认 Session、各 partition
 * 以及 `<webview>` 自建的 Session。必须在 `ready` 之前注册：事后逐个补设会晚于下载发起。
 */
export function disableSpellcheckOnSessionCreated(app: SessionCreatedEmitter): void {
  app.on("session-created", disableSpellcheck);
}
