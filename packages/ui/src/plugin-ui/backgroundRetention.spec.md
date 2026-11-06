# 插件页面后台保留

普通MCP页面继续沿现有窗口容量与五分钟回收；仅资源真实\_meta.ui.backgroundRetention=true的页面进入官方后台保留策略。共享容量仍归PluginUiPageManager；新增保留策略只决定该类页面何时可参与已有回收，不保存第二份页面或会话事实。

最多四个后台保留页面不因五分钟定时器淘汰；超过四个时，仅空闲至少30分钟且Agent再次确认可回收的页面可被收回。并发回收先预占候选，不能淘汰到四页以下。busy/审批保持；Agent拒绝后等待状态事件，不零延时重试。窗口最小化由真实document visibility计算，不拿连在DOM的零尺寸forceMount锚点当可见。

renderer承载层只对显式保留/初始化期间提供不可交互、低透明的后台表面；握手前不猜inline/fullscreen能力，握手后只使用页面实际声明模式。未声明页面恢复普通隐藏策略。侧栏收起与切换标签同步解绑布局锚点，页面实例仍由既有窗口owner持有。嵌套iframe预览导航不等于插件文档重载；真正沙箱文档重载仍失效。

Main通过现有DesktopBrowserScreenshotActivityController为该sandbox/guest取得活动租约，复用低频捕获泵，不全局关闭backgroundThrottling。活动请求必须匹配应用窗口sender、sandboxId/initId且排除GenUI；guest仍加载时保留请求，did-stop-loading后接续。销毁、撤销和清除所有数据释放同一租约，不另建Host。

```mermaid
sequenceDiagram
 participant Resource as 真实MCP资源元数据
 participant UI as 原页面owner
 participant Policy as 保留策略
 participant Main as 原生活动租约
 Resource-->>UI: backgroundRetention=true
 UI->>Policy: prepared/activity/visibility
 UI->>Main: 当前sandbox/init后台活动
 Main-->>UI: 原资源租约
 Policy->>UI: 超额且30分钟空闲候选
 UI->>Resource: 现有Agent原子tryRecycle
 alt 实际可回收
 UI->>Main: 释放活动租约
 UI->>Policy: released
 else busy或拒绝
 Note over UI,Policy: 等状态事件再评估
 end
```

验收：普通/保留页面策略不同；四页下不误回收，五页超额并发只收一页；busy与拒绝不热循环；窗口可见性影响空闲计时；零尺寸锚点不抢承载，初始化可握手且无点击穿透；Main错误owner/init和GenUI拒绝，早到请求在真实加载停止后恢复，销毁只释放原lease。真实PC最小化/恢复、CPU与多窗口资源释放单列，不以计时器替身作为性能结论。
