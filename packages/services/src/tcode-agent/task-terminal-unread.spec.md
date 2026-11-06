# 用户中断与任务未读

sessions-index 的 completedInterrupted 表示用户停止或新的输入中断旧执行。现有 task index 摄入仍发布 terminal 和 prompt-ready，任务状态仍收口为 completed；只取消 background_terminal 未读信号。成功完成及错误继续按既有目标状态规则产生未读，不能因本次修复停止 Host 下一命令的放行。

验收从真实 syncer 的物理 sessions-index snapshot/delta 摄入，观察任务 patch、workspace 广播和 terminal/ready 事件；不以 UI 隐藏红点代替服务端信号修复。workspaceIdentity 与同路径的其它作用域继续隔离。
