# Gen UI 与离线 Visualize

复用 ZCode 协议、服务、UI、Visualize 插件和固定离线资产。执行 Host 负责受控可视化输出根内的非符号链接文件读取；fork 可引用根内父会话文件。交互状态由本机 Host 按 workspace identity/session 保存，有界并发锁和原子写入。

复用窗口页面管理器，展开或切位置保持实例。HTML 片段、标记、流式完成门禁、tweak、状态恢复、复制图像与后续消息沿上游行为。状态变化不自动开回合，后续消息走现有 CommandInbox；发送与历史编辑携带的非空 `genUiContext` 必须先确认 Host 和执行端能力，旧端不支持时拒绝发送，空数组保持普通输入兼容。原生操作通过 IPlatformService，外部打开要求真实用户手势。

库、字体、CSS 随包离线加载，缺资源报错，不访问 CDN。额外页面请求遵守默认关闭与显式域授权。Web/受限环境正确显示替代入口，不假称拥有桌面原生能力。

验收 .agent-runtime/upstream-sync/qa：标记/流式/非法输入、越界/符号链接/大小、Home/fork/远端已有文件、状态并发/恢复/身份隔离、展开/tweak/图像/消息/用户手势、离线资产和普通卡降级。
