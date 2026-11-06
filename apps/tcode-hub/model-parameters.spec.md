# Hub 逐模型参数与能力

## 产品规则

Hub 模型配置可逐模型覆盖 TCode 现有规则：启用状态、上下文容量、最大输出词元、思考档位及映射、图片/视频/音频/PDF 输入、工具调用、结构化输出、模型原生联网和会话中途系统消息。原生联网能力声明不打开个人 WebSearch/WebFetch。字段默认取客户端内置规则的值（管理台称「默认值」）；Hub 只保存与默认值不同的字段，单项和整个模型都可「恢复默认」。图片数量继续支持 1–1000 或 null 取消限制。

输出容量是模型硬上限，不更改会话的输出预算。思考档位按低到高保存；会话选择仍由既有 ModelSelection 所有者维护，移除档位复用原选择归一化。管理台固定中文、亮色、无页脚。常用容量、档位组合和请求映射提供选择；特殊数值、档位与表达式放在高级入口。请求写法由管理员按服务选择：reasoning_effort、reasoning.effort、thinking、enable_thinking、DeepSeek 的 thinking 加 reasoning_effort、Anthropic 自适应或预算，以及自建推理服务（vLLM、SGLang）的 chat_template_kwargs.enable_thinking 与 chat_template_kwargs.thinking，不无条件混写不同服务私有字段（客户端内置的通用写法只是未识别模型的兜底，管理台不提供它作为选项）。自定义表达式由当前共享编译器校验。不提供思考选项的模型使用唯一 disabled 档位与空映射，保留完整 option spec 且不发送思考参数。需要关闭支持思考的服务时，选择该服务的映射，让 disabled 写入 thinking.disabled 或 effort.none。

管理台编辑器围绕「有效值」呈现，而不是让管理员处理继承关系：先识别模型是否命中客户端内置规则（命中显示「已识别」与系列名，否则显示「通用默认」），各字段显示客户端实际使用的值，被管理员改动的字段标记为已修改并可单项「恢复默认」；思考配置先选「不支持」「开 / 关」「分档位」，再选请求写法与档位，并逐档位预览编译后的实际请求片段。常见系列可用「快速配置」一键套用：「照搬官方接口的配置」把客户端对该系列代表模型的思考方式与能力开关复制到当前模型（容量不变；代表模型的默认值与通用默认值没有差别的接口类型下不提供，避免套用后什么都不变），「自建 vLLM / SGLang」只设置思考方式与档位，沿用 vLLM / SGLang 的对话模板开关约定；其中没有公开部署文档支撑的系列（Qwen3.5、Qwen3.8、GLM-5、DeepSeek V4）在界面提示尚未验证。客户端规则文件作为带内容哈希的静态数据资源随管理页发布，由页面同源读取，Hub 不另存副本，旧版本客户端的默认值可能不同；规则不嵌入脚本，因为其中的服务商地址会被管理页构建门禁拦截。模型 ID 的建议来自内置服务商模板、已登记配置与管理员点击后获取的上游模型列表；获取只由管理员显式触发，规则见 `hub.spec.md` 的「上游探测」。

## 所有者与接口

ProviderPresetStore 的 model_settings JSON 是已接受配置的唯一所有者，复用 provider-presets POST/PUT、原修订和长轮询，没有新表或个人配置政策。modelSettings 按已登记 ID 索引；旧 supportsImage/maxImages 原样兼容，其余可省略。删除模型同步移除设置；更新省略 modelSettings 保持原值，空对象撤销所有覆盖。

纯共享合同校验字段与 option map，Hub 和 ProviderNode 通过公开子路径复用。ProviderNode 投影到现有 ModelConfigRules，hub:端点:实例:配置 ID 身份不变。安装级 HubClientControl 持久应用后确认修订；Agent 通过原只读缓存入口读取同一投影。客户端受管模型只读、个人文件不改写，在线同步维持 30 秒上限；失联沿用最后有效配置，不阻断普通会话。

```mermaid
sequenceDiagram
  participant A as 管理员草稿
  participant H as Hub配置存储
  participant C as 安装级控制监督器
  participant R as 现有模型Registry
  participant S as 会话选择所有者
  A->>H: 原接口提交逐模型差异
  H->>H: 校验、原子保存、修订递增
  H-->>C: 原长轮询返回协商后的快照
  C->>C: 校验并持久化，再确认修订
  C-->>R: 同一ModelConfigRules投影
  R-->>S: 可用档位及能力
  S->>R: 保留或归一化原选择
  R-->>S: 映射后的实际请求参数
```

## 版本兼容

X-TCode-Model-Capabilities: image-count-limit-v1 保持不变，新客户端另发 X-TCode-Model-Parameters: model-parameters-v1。新 Hub 对新声明返回完整设置，对仅图片声明返回旧 supportsImage/maxImages 形状，未声明完全省略 modelSettings。旧 provider-presets 接口不变；0.0.6/0.0.8 strict 解码继续可用，新客户端也能连接旧 Hub。

缓存允许原图片标记与新参数标记；升级首次要求完整快照，同修订迁移仅允许旧能力投影逐字一致，真实冲突和过期修订仍拒绝。本次客户端发布递增到 0.0.9，根与 desktop 一致。正式更新源与上传顺序不变；0.0.6 现场 404 需单独发布实际服务器，隔离成功不算现场修复。

## 验收

1. 全部字段创建、编辑、读取、重启、单项/全量继承，多模型隔离与删除清理。
2. 未知字段、类型、整数、图片、空/重复档位、映射和模型 ID 严格校验；失败原数据及修订不变、草稿保持。
3. 三类 GET/control 契约及旧 strict 解码；旧缓存首次升级、同修订迁移、真实冲突与端点切换。
4. 全部表单选项、高级设置、失败、取消、重复提交、键盘与六宽度布局；无外部资源请求。
5. 两真实客户端 30 秒同步、只读、个人文件不变；界面和 Agent 实际使用最新思考/容量/能力。
6. 三协议实际请求验证所选思考字段与输出映射；无多余私有字段；图片拒绝/恢复。
7. Hub 停机/重启与全部既有源码回归；typecheck、lint、架构、最终包外联、安装包和镜像验证。ARM 未实机运行如实说明。

测试源、数据、报告、截图及构建输出全部位于 .agent-runtime。执行证据单独记录，计划不算通过。

开发输出目录可通过本地目录链接映射到 .agent-runtime；Hub 打包落地页时复制实际文件内容，不能把开发机链接当作分发资源。
镜像构建上下文也在所选输出目录临时展开文件本体，避免 WSL/Docker 无法读取 Windows 目录链接。只复制 Dockerfile、hub.mjs、管理页和落地页，构建退出后移除临时上下文；制品校验仍与原 dist 逐文件比对。
桌面内置插件同样复制实际运行文件，不保留构建目录链接；原有过滤、清单与必需资产校验不变。
