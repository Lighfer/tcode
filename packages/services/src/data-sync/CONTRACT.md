# data-sync-service

统一用户配置同步通道，行为与失败合同见[sync.spec.md](sync.spec.md)。五个公共方法按严格六类category分派，保留a9分类实现及当前TCode路径/身份/信任边界。无持久化同步队列或另一端缓存；每次导入仅由当前环境的原文件与配置owner写入。

`index.ts`和`contract.ts`可供Renderer使用；`node.ts`只导出Node装配函数，文件/归档实现位于适配层，不能由UI深导。模型读取/重试继续使用既有Main provisioning合同，不进入六类写通道。
