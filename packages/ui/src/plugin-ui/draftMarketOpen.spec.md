# 插件市场打开根草稿面板

市场打开已安装插件面板复用真实listSurfaces和现有侧栏请求；不另建会话、安装状态或Runtime。管理页可显式includeDisabled读取当前PluginMetadata已解析的真实面板声明，不启动MCP、Helper或动态探测；普通查询继续只返回已启用插件。不把MCP组件或市场安装记录当作存在面板的证明。停用插件先通过现有按插件写操作显式启用，成功后以默认查询重新读取真实面板；一个直接打开，多个让用户选择，没有面板明确提示。平台不支持或远端不支持时保留可识别反馈。请求捕获工作区identity、目标服务和原页面代际，旧启用/查询结果不能打开新目标。

主导航市场的打开动作回到现有根草稿，保留项目、已有草稿输入及分组位置；不把当前正式会话当作目标。现有workbench/pane owner退出分组并回到主pane；工作区session store只保存一次性面板打开意图，包含递增requestId和当前draftRuntimeInvalidationVersion。草稿预热/初始化尚未完成时保留意图；主pane聚焦且真实Runtime ready后，先原子清除当前意图再打开，StrictMode重复effect不会重复消费。

进入正式任务、明确新建草稿或能力失效时清除旧意图。清除按requestId匹配，不得删除后来请求；不同workspaceIdentity互不覆盖。草稿预热失败继续沿原重试入口，不创建第二条fallback会话。手动文档面板沿既有documentViewerInstance生成独立instanceId。

runtimeInitialization是原CLI激活/水合事实，不代表全部MCP连接成功。缺字段保留旧发送端兼容；initializing和failed期间不受理发送、附件上传及执行型工具操作，模型、模式和提示词增强入口随初始化门禁禁用，草稿文本仍可编辑。初始化中不额外显示提示，failed显示简洁错误与重试。手动重试只携带当前failed.attemptId，经原订阅链重试，旧attempt不能覆盖新激活；成功后同一草稿意图仍按上述一次性规则消费，不把重试变成另起会话。

```mermaid
sequenceDiagram
 participant Market as 市场投影
 participant CLI as 原插件服务
 participant Store as 工作区UI store
 participant Pane as 根主pane
 participant Runtime as 原草稿Runtime
 Market->>CLI: 显式启用（需要时）并重读listSurfaces
 Market->>Store: 回根草稿并写入一次性打开意图
 Pane->>Runtime: 原预热/等待激活
 Runtime-->>Pane: 实际ready
 Pane->>Store: 核对identity/草稿代际并先清除原意图
 Pane->>Pane: 原侧栏打开请求
```

验收覆盖等待ready后仅打开一次、切任务/草稿失效/后来的request不被旧清除、同路径不同identity隔离、多面板选择、启用失败零打开、查询迟到/页面卸载零打开；实际市场→草稿→真实面板及首发持久化另列PC/运行时集成。
