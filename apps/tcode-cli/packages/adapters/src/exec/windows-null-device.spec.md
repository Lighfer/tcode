# Windows 空设备与 POSIX 命令

Windows 上执行 Git Bash/POSIX 命令时，`>nul`、`2>nul`、`>>NUL` 等 CMD 风格空设备重定向会创建工作区实体文件，需在实际执行前识别并纠正为空设备 `/dev/null`。只修改语法上的字面重定向目标，不修改字符串内容、脚本文档、here-document 内容、普通文件名（如 null.txt）或显式 CMD 命令。需要保留权限审批与实际执行的语义一致，不能将危险命令改写成绕过审批的路径。

执行适配器拥有平台和 shell 方言；工具处理器在已知方言下调用纯语法转换，不做额外 IO。工具说明同时明确 Git Bash 的空设备写法，减少模型生成错误重定向。Windows CMD 保留 NUL，macOS/Linux 不改写用户路径。不得通过后台删除工作区中的 nul 文件掩盖原因。验收在 `.agent-runtime` 隔离目录复现原问题并执行修复路径，验证同步、后台、stdout/stderr、追加重定向、引号、子命令及正常文件写入。
