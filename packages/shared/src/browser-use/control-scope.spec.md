# 浏览器控制资源作用域

浏览器后端的id及generation由持有实际guest资源的Main生成。Host仅读取初始化时传入的事实并转发，重建Host不能重造后端代次。未初始化时返回明确不可用，不猜测身份。

支持controlScopes的后端由CLI既有BrowserControlBroker为每个实际路由分配控制scope。路由包含workspaceIdentity优先键、remoteSessionId及Desktop连续或Web可恢复投递类型；同路径不同路由不能覆盖。openScope确认后才执行业务命令，关闭改发releaseScope并等待Main确认released或absent。未知建立或释放结果保留原scope身份供重试，不能因Promise失败丢掉资源责任。

协议controlScopeId可选，原无此字段的命令及结果仍可校验；新命令openScope/releaseScope与scope结果同源于shared schema，CLI contracts结构镜像同步。子代理共用父tab时只释放绑定，独立tab在owner确认释放后才删绑定；旧绑定迟到关闭不能删除新绑定。原窗口/会话/workspaceIdentity/remoteSessionId鉴权保持。

验收覆盖旧字段缺省、未知owner、Main代次重建、scope建立拒绝和未知结果、业务取消沿原route、释放失败后重试及旧child绑定回调。

## Main 与 Host 初始化

Main 现有 BrowserGuestManager 的后端身份随 init-local 的可选 browserBackendIdentity 进入 Host；运行时 schema 必须保留该字段。旧消息缺省仍兼容，Host 不得据缺省身份新建或猜测后端身份。控制请求继续携带原 backend generation 与 controlScopeId，最终由 Main 判定失效。

## Agent 到 Main 的转发链

scope 的建立、业务命令与释放走同一条链路，链上每一跳只中继，不解释、不补造、不丢弃 controlScopeId：

```text
CLI BrowserControlBroker（分配并持有 scope）
  → interaction/browserExecute（shared 的 tcodeBrowserExecuteParams）
  → Host 的 Agent 服务中继（入参由 buildBrowserExecuteRelayInput 构造）
  → Host 浏览器 Main 桥
  → Main BrowserGuestManager（登记、校验、释放）
```

- 请求带 controlScopeId 时，中继把它原样交给下游执行器；请求没有该字段时，下游入参也不带该键，旧调用方保持兼容。
- openScope 与 releaseScope 到达 Main 时没有 controlScopeId，Main 以「缺少浏览器控制作用域」拒绝。中继丢字段会使该后端上所有 tab 命令在建立 scope 这一步失败，而不经 scope 的 agent.browsers.list() 仍然成功；出现这种不对称时先核对中继是否保持字段。
- 中继入参的构造集中在 buildBrowserExecuteRelayInput 一处。协议 schema 接受的每个字段都必须出现在中继入参里，新增字段时同步处理，不能只在 schema 中声明。

补充验收：对 openScope、带 scope 的业务命令、releaseScope 各验证一次 controlScopeId 原样到达执行器；缺省时入参不含该键；以 schema 字段表断言入参覆盖全部字段。真实桌面上，在启用 scope 的 IAB 中完成新建 tab、导航、页面快照、点击、输入与截图，并由独立页面夹具记录到对应事件；会话结束后 scope 已释放。
