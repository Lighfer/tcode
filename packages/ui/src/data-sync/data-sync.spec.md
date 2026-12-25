# 统一远程数据同步

PC设置与既有技能/MCP/插件同步入口统一进入同一弹窗。目标列表只投影现有SSH/WSL/Docker历史和连接注册表，使用workspaceIdentity隔离工作区、remoteSessionId路由当前连接、既有hostIdentity记录上次同步结果。离线目标不能开始操作；断连或目标服务代际变化使在途UI结果作废，不把操作回退到本机。

source与target可互换，交换方向时同时反转MCP项目路径映射并重新比较。技能、插件、MCP、子智能体、命令、Hook列项/哈希比较、默认选择、差异确认、逐项导入和结果均沿官方实现；差异项默认不选，目标独有项不删除，覆盖携带expectedTargetHash。父子技能批次使用最上层选中祖先同批且祖先在前。UI的选择不是授权，文件与配置检查由目标服务再次执行。

内置子智能体的来源和目标分别显示具体模型与已设置的思考档位，或显示「跟随主模型」。跟随标记对应的空模型标识不得显示为空白模型名。未设置的默认项不主动同步。

插件分类由inline目录服务和实际marketplace安装服务组合；来源与版本不支持时明确blocked，不空成功，不经官方账号或隐式catalog请求。用户显式配置的自有市场仍沿现有联网许可；Hub来源通过原安装入口。安装/添加来源阶段可逐项停止，停止不取消其它已受理项。完成后原能力刷新队列串行执行，不冒充Runtime同步事实。

模型配置单独显示Personal只读视图及原Main provisioning状态/失败阶段码/重试；不加入勾选或推送全部，不引入任意反向模型写入或新的凭据路由。只读区复用既有providerSettingsService.getView，其临时响应可能包含访问密钥；该区域只保存掩码和公开模型字段，不把原始视图写入React状态、store、日志或缓存。Main新增接口只返回窄状态与重试结果，按真实窗口归属校验remoteSessionId，只推进原lane的generation，不另建同步链。OAuth不迁移，Hub与用户覆盖优先级保持。

弹窗是选择/加载/本次推送状态唯一owner，所有异步发布核对来源服务与目标服务及连接代际。推送期间禁止关闭或交换方向，分类串行、单项失败继续，其它会话任务仍由原CLI准入。结果采用目标逐项created/updated/skipped/conflict/failed事实，结束后由本机Host同步结果owner记录时间和结果，不写远端配置，也不增加遥测。

验收包含两端真实分类服务和文件的正常/冲突/坏配置失败、父子顺序、目标独立子项、版本/依赖与安全options；React验证双向比较/选择/结果、断连换服务晚到与停止单项；实际RPC与最终PC覆盖现有Host和identity链路。仅有替身或纯函数结果不能证明真实远端导入/安装。

```mermaid
sequenceDiagram
 participant UI as 同步弹窗owner
 participant Source as 原来源服务
 participant Target as 原目标Host服务
 UI->>Source: list与按需hash
 UI->>Target: list与按需hash
 UI->>UI: 比较/用户选择
 UI->>Source: 导出选中项
 UI->>Target: 预检+显式导入及expectedTargetHash
 Target-->>UI: 逐项真实结果
 UI->>Target: 重读受影响项/原能力刷新
 UI->>UI: 仅当前代际发布
```
