# Node HTTP 响应适配

复用 ZCode incoming-response。Node IncomingMessage 到 Web Response 的转换只有一个入口，适用于当前自定义 CA、代理和请求适配链路，不改变允许地址与代理配置。

读取原状态、响应头和流。101、103、204、205、304 不附正文并消费消息，便于连接回收。Web Response 不能表示的状态以可识别 TypeError 拒绝该请求，不能在 HTTP 回调抛出未捕获异常终止 Agent。取消、断开和异常头保持正常失败链路。

验收：回环真实 HTTP 服务覆盖成功、204/205/304、999、缺状态、异常头、流式断开、取消和代理；失败后进程及后续请求仍可用。上游测试移入 .agent-runtime/upstream-sync/qa，保留来源。
