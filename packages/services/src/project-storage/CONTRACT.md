# project-storage

持久化规则见 ../project/project.spec.md。只写项目组织态，既有任务事实和组织状态仍由 TaskIndexRepo 的公开适配端口维护。所有数据库访问位于 adapters 层，事务中不跨 await。模块不读取文件目录、创建 Agent 或自行推断远端归属。
