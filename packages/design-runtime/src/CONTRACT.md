# Design runtime

注入嵌入式浏览器设计工具的页面运行时模块。

- 页面侧函数（`createElementInspector`、`installDesignRuntime`、`readDesignPageSignals`、`createDesignStageController`、`createDesignOverlay`、`createDesignStyleController`）通过 `.toString()` 序列化后在 guest 页面执行，函数体必须保持自包含：只能使用参数和页面全局对象。
- 页面 → 宿主通信采用 `window.postMessage({ [bridgeKey]: 1, events })`，由内置浏览器固定 guest preload 校验来源、形状和大小后通过 `sendToHost` 转发。宿主 → 页面采用固定 `DesignRuntimeCommand` 集合通过 `executeJavaScript` 下发。由于页面脚本可伪造事件，宿主侧解析器（`parseDesignRuntimeEvents`、`parseDesignPageInfo`、`parseDesignPageSignals`）会对所有字符串和数组执行上限裁剪（`DESIGN_PAGE_LIMITS`）；结果最终只作为用户可见、可删除的元素上下文引用，伪造的源码路径只会匹配失败。
- 运行时仅持有页面投影（选中框、样式预览）；页面上报选区，宿主持有并同步 CSS 变量预览和当前激活方案（variant），并在页面重载重新注入后推送恢复。
- `sourceEdit.ts`（依赖 `parse5`，仅宿主侧使用，不注入页面）按标签名、下标、兄弟节点数以及 `id` / `class` 将选中元素定位回本地 HTML 源码，仅改写对应元素的 `style` 属性、纯文本内容或 `:root` CSS 变量值；任意失配返回 `null` 不写盘，宿主通过预期内容比对执行安全写入（`IFileService.writeDesignSourceFile`）。
