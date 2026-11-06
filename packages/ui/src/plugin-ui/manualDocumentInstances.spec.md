# 手动文档窗口与不透明恢复键

文档、PDF、演示文稿和表格的手动面板入口每次生成独立instanceId。原surfaceId保持清单的路由身份，实例scope由surfaceId与instanceId派生；工具调用继续沿原显式surface路由共享，不因该功能改成每次新窗口。已保存标签恢复使用原instanceId，不重复拼接实例后缀。其他插件入口缺省维持同scope激活原标签的行为。

窗口页面仍归既有Page owner管理，工作区/会话/插件/资源与实例共同参与页面键。宿主只把该内部键的SHA-256摘要作为surface stateKey下发，不能把路径、会话身份或原页面键放到插件能力。摘要在创建控制器前完成；期间页面换代时沿原incarnation取消，不创建新资源owner。页面重新显示或回收重建保持同一实例摘要。

## 验收

- 同一草稿里手动打开两个文档窗口得到不同标签/scope/页面键；关闭一个不关闭另一个。
- 序列化后恢复同一instanceId得到同一scope和标签身份；缺少instanceId的旧标签保持原规则。
- 普通工具surface仍复用原scope，其他非文档入口不强制多实例。
- 实际SHA-256摘要稳定且仅包含十六进制摘要，不含工作区路径、会话或插件内部键；不同实例不同摘要。
- 真实PC由办公插件打开不同文件并分别操作、关闭/恢复验证，单元键测试不代替真实文档面板。

```mermaid
sequenceDiagram
 participant Entry as 手动文档入口
 participant Tab as 原侧栏标签owner
 participant Page as 原Page owner
 participant App as 插件页
 Entry->>Tab: canonical surfaceId + 新instanceId
 Tab->>Page: 原工作区/会话与实例scope
 Page->>Page: SHA-256内部page key
 Page->>App: surface id + opaque stateKey
 Note over Page,App: 不下发路径或会话内部键
```
