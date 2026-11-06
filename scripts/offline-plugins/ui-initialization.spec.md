# Craft 编辑器恢复文件与自动化连接

## 范围与来源

PhotoCraft、VectorCraft、PDFCraft、DesignCraft、WordCraft、GridCraft、DeckCraft、CADCraft、SoundCraft 的固定原版0.2.4归档使用同一客户端初始化链：SDK、资源、WASM和画布就绪后读取已有文件结果，再启动自动化连接。官方插件仓库固定提交 `0cc58d6aa29644f50af1d7ac2fa4c4eb7ada95d9` 的 `ui-plugins/craft-runtime/client.mjs` 保留相同依赖。独立Hub插件并未包含在ZCode3.17.2签名桌面安装器的内置组件中。

服务端文件资源属于当前MCP进程的内存Map；会话历史中的旧文件URI不会跨进程持久化。文件失效必须报告，不能恢复旧token、重写历史结果或持久化该Map来假装可用。

## 唯一所有者与顺序

原Page仍持有编辑器、待打开文件和错误显示；原MCP桥接持有自动化token、许可和工具就绪判断。打包适配只改变两者的初始化依赖，不增加Host状态、授权通道或重试机制。

```mermaid
sequenceDiagram
  participant Page as 当前Page
  participant Files as 当前MCP文件资源
  participant Bridge as 原自动化桥接
  Page->>Page: SDK/资源/WASM/画布初始化
  Page->>Files: 读取恢复文件
  alt 文件失效或导入失败
    Files-->>Page: 原可识别错误
    Page->>Page: 保留原错误状态和notice
  else 文件有效
    Files-->>Page: 已校验的文件字节
    Page->>Page: 原文件导入
  end
  Page->>Bridge: 原_editor_attach与权限流程
  Bridge-->>Page: 当前token
  Page->>Bridge: 原poll/write/reply
```

1. 只有画布已就绪后的恢复文件读取失败可以反馈后继续原自动化连接。SDK、资源、WASM或画布启动失败仍使boot失败，不能进入attach。
2. 不改变原\_editor_attach、token、automationReady、poll、工具就绪和文件校验逻辑。未授权或连接失败仍失败；不把画布loaded当成自动化就绪。
3. 初始恢复文件错误由本Page记录来源。后续新open_editor文件成功加载时，只清除这一来源尚未被其它错误替代的陈旧错误；不清除自动化连接等其它失败。
4. 保留原文件打开失败提示；不自动重放变更，不重新请求原失效资源，不修改任何工具预算。已有导出重试维持原含义。
5. 正常新文件、手动导入及既有保存链不新增前置条件；原Server、WASM、字体、离线库和许可证保持原字节。

## 打包与兼容

九个已发布的TCode适配版0.2.5-tcode.1保持原字节，新初始化适配版为0.2.6-tcode.1。既有客户端更新比较器会coerce掉预发布段，仅提升tcode修订号无法触发更新，因此提升patch版本，不修改旧客户端比较规则。打包必须从`dependencies/offline-plugins`的已校验固定输入加正式适配代码生成，不读取机器缓存中的手改HTML。每次适配记录原panel与输出panel的长度/SHA-256、修改原因与版本，已知锚点数量不符立即失败。

原打包入口及默认目录保留；可明确选择要重建的插件，不改变未选择插件。若目标ZIP已存在，只允许完全相同字节；内容不同则报错并要求独立输出目录，不能覆盖旧发布归档。发布新版本时须显式使用新目录，旧latest仍可能是升级基线，不能当作可丢缓存。Hub交付保留真实旧版回退包，用户仍通过原市场更新；安装状态和禁用状态由现有客户端管理，不因新版本自动开启。

## 验收

- 对九份实际固定panel初始化函数验证修前失效文件阻止attach，修后错误仍可见且进入原attach；有效文件保持正常。
- SDK、资源或WASM致命失败仍不attach；后续新文件成功只清本次恢复文件错误，其它错误不清。
- 包内所有非适配成员与固定输入逐项对照，原Server和引擎字节相同；旧发布ZIP不变，新版本manifest与provenance一致。
- 真实旧版安装→新包更新、鲜会话与冷恢复后重新open/editor保存由最终Windows产物验证，不以隔离函数测试代替GUI或权限验收。
