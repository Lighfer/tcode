# 自定义命令的脚本文本转交

自定义 slash command 解析只读取模板并返回提示文本，不执行进程。模板正文中的 inline/fenced `!` shell 块改写为明确来源的 Bash 工具步骤，再替换用户参数；参数中的同形文本不得被提升为脚本。

插件根目录和数据目录复用已有 TCODE/CLAUDE 变量。Windows 绝对路径写入 Bash 正文时采用正斜杠，保留模板本身的引用；不对 URI 或普通文本进行全局路径替换。缺失变量保持明确的未执行说明，不以空值静默运行。

bootstrap 与独立 CLI 使用同一 contracts 转交函数。实际执行仍通过 Bash 工具、PermissionService 和现有审批/模型代审路径，拒绝或 Plan 限制不产生脚本副作用。解析过程不持有 ExecutionPort。

验收覆盖 inline/fenced、空块、缺变量、中文空格路径、参数注入及两入口等价；解析无害标记脚本时副作用为零，只有随后获准的真实工具调用才可执行。新测试位于 `.agent-runtime/upstream-sync-3.17.2/qa/runtime`。
