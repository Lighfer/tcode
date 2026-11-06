# 自动 Git 快照安全与事实

上下文 adapter 自动读取 Git 不经过工具审批，因此只能执行 PATH 中确认的绝对 Git 路径，不能由工作目录里的同名程序接管。自动执行移除继承的仓库选择与 Git 配置变量，注入固定安全配置，关闭 fsmonitor、hooks、自动维护及其他会触发外部副作用的能力。

PATH 按目标平台处理绝对条目；保留 Windows 盘符、UNC、引号与空格语义，不把 POSIX 分隔规则用于 Windows。Git 可执行文件查找不把工作目录隐式加到 PATH。

是否仓库由真实目录路径向上查找 `.git` 文件或目录得出，兼容 worktree/submodule 和 symlink。Git 字段独立并行读取，复用原有输出预算与三秒命令超时，并响应调用方取消。无提交分支使用符号引用，不把无输出错误伪装为可靠仓库信息。

安全执行和 PATH 环境处理保留在 adapter 内，不能变成业务层直接启动进程的另一入口。现有公开导出兼容，环境/指令/system-role 的所有权不变。

验收在隔离夹具中证明 cwd 假 Git、fsmonitor/hook 和 GIT_DIR/GIT_CONFIG 污染不生效；覆盖绝对 PATH、Windows 空格路径、无 Git、取消、无提交分支及符号链接仓库。新测试位于 `.agent-runtime/upstream-sync-3.17.2/qa/runtime`。
