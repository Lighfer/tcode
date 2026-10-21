# project

产品规则和验收见 project.spec.md。UI 只调用 contract.ts；服务检查所属 Host 目录并向 project-storage 提交组织命令。目录存在性为只读派生事实，不进入数据库。项目变化和任务索引变化只通知重新读取权威树，不复制任务状态。既有 SSH/WSL/Docker attachment 负责服务路由，不新增远端常驻服务或设备注册。
