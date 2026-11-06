# data-sync

统一远程数据同步，六类比较/选择/导入沿固定a9 domain与原弹窗owner；模型区只读Personal视图及原Main provisioning状态/重试。具体规则见[data-sync.spec.md](data-sync.spec.md)。

contract是跨模块入口；domain仅纯比较与映射，app经服务接口执行IO，ui复用现有控件。连接目标来自当前Host/remoteSession注册表，不引入SourceServer。配置和Runtime事实均不在本模块持有。
