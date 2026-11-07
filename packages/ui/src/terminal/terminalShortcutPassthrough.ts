import { SHORTCUT_COMMANDS } from "@tcode/shared";
import type { KeyboardShortcutPlatformInfo } from "@/lib/keyboardShortcuts.js";
import {
  matchesShortcutBinding,
  type EffectiveShortcutBindings,
  type ShortcutBindingEvent,
} from "@/shortcuts/bindings.js";

/**
 * 判断终端是否应跳过这次按键：它命中了应用快捷键（命令中心、侧栏、终端开关等）时返回 true。
 *
 * 应用的窗口级快捷键由 window 监听处理，但事件仍会继续到达 xterm；xterm 照常把 Ctrl+K 之类
 * 的按键写给 PTY，终端输入行就留下 `^K`，之后输入的命令前会带着这个字符。
 * 调用方在 xterm 的自定义按键处理里返回 false 即可让 xterm 不再处理，且不取消事件，
 * 应用快捷键仍然生效。
 *
 * 只考虑带 Ctrl/Cmd 的组合键：用户可以把命令绑成裸键，但终端里的普通输入不能因此被吞掉。
 * 长按产生的 repeat 事件对快捷键内核是噪声（不触发命令），但仍要跳过，
 * 否则第一次之后的重复按键会逐个漏进终端。
 */
export function shouldTerminalSkipAppShortcut(
  event: ShortcutBindingEvent,
  bindings: EffectiveShortcutBindings,
  platformInfo?: KeyboardShortcutPlatformInfo,
): boolean {
  if (!event.ctrlKey && !event.metaKey) return false;

  const probe: ShortcutBindingEvent = { ...event, repeat: false };

  // 与 useAppKeyboard 的分发范围一致：只有 window 通道的全局命令由 window 监听处理；
  // composer 作用域命令（发送、换行）只在输入框内由 Lexical 消费，终端里的 Ctrl+Enter 必须照常送给 PTY；
  // menu 通道由原生菜单加速键处理，不在这里判断。
  return SHORTCUT_COMMANDS.some(
    (entry) =>
      entry.channel === "window" &&
      entry.scope !== "composer" &&
      (bindings[entry.id] ?? []).some((binding) =>
        matchesShortcutBinding(probe, binding, platformInfo),
      ),
  );
}
