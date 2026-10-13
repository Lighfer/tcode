# ApplyPatch

直接复用 ZCode 的结构化补丁契约、解析器、应用算法和工具 handler。文件 IO 仅经 FileSystemPort，权限、路径、编码、换行和 revision 使用现有工具边界。

先解析并校验整批文件，再逐文件写入。支持新增、更新、移动和删除，空/非法/匹配失败有明确错误；更新保留已检测编码和换行，并检查并发 revision。结果进入既有工具结算、文件变更和差异投影。逐文件 IO 中途失败不承诺跨文件事务回滚。

验收：多 hunk、多文件、增删改移、Unicode、GBK/GB18030、CRLF、权限拒绝、越界、冲突和 IO 中断。测试目录 .codex-runtime/upstream-sync/qa；真实文件保存在隔离 fixtures 下，不修改用户工作文件。
