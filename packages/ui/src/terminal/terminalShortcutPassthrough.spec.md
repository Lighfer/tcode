# 内置终端与应用快捷键

## 行为

焦点在内置终端时按下应用快捷键（命令中心 Ctrl+K、Ctrl+Shift+P，侧栏、终端开关、设置、查找、历史导航等），应用照常响应，终端不再把同一次按键写给 PTY：输入行不会留下 `^K` 之类的字符，之后输入的命令前也不会带着它。

- 范围与 `useAppKeyboard` 的分发一致：`window` 通道且不属于输入框作用域（`scope !== "composer"`）的命令。输入框的发送、换行快捷键只在聊天输入框内消费，终端里的 Ctrl+Enter 等照常送给 PTY；`menu` 通道由原生菜单加速键处理，不在这里判断。
- 判断读取当前生效的快捷键表（默认 + 用户改键）。用户把命令改绑后，旧键位重新交给终端。
- 只考虑带 Ctrl 或 Cmd 的组合键。用户即使把命令绑成裸键，终端里的普通输入也不会被吞掉。
- 长按产生的重复按键同样跳过，否则第一次之后的重复事件会逐个漏进终端。
- 不是应用快捷键的组合键（Ctrl+C、Ctrl+R 等）和既有的复制、粘贴处理不受影响。

## 所有者

判断由 `terminalShortcutPassthrough.ts` 的 `shouldTerminalSkipAppShortcut` 持有；`TerminalSession` 的两处 xterm 自定义按键处理（常驻终端与下侧终端）都在复制、粘贴处理之后调用它，返回 false 让 xterm 不再处理该键，但不取消事件，应用快捷键继续由 window 监听消费。

## 验收

- 焦点在终端按 Ctrl+K：命令中心打开，终端输入行没有 `^K`（`terminalShortcutPassthrough.test.ts` 覆盖判断规则；真实终端行为需在 PowerShell 里复测）。
- 按 Ctrl+C、Ctrl+R、Ctrl+Enter 仍由终端接收。
