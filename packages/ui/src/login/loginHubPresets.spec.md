# 欢迎页消费 Hub 受管模型

> 当前版本没有首次启动欢迎页：`WelcomeScreen` 组件没有入口引用，`Root.tsx` 固定 `welcomeScreenOpen: false`，
> 全新安装直接进入主界面并提示“当前没有可用模型”。下文的规则只在该组件重新接入后生效；
> 受管模型的同步、默认选择与只读规则不依赖欢迎页，仍以 `packages/provider/hub-managed-models.spec.md` 为准。

Hub 模型同步由安装级控制监督器持续执行，欢迎页只消费现有 Provider Settings/Model Selection View。
完整所有者、缓存、只读和故障规则见 `packages/provider/hub-managed-models.spec.md`。

## 行为

- 页面不再请求旧推荐接口，不创建 Personal Provider、不添加模型、不探测或回滚 Hub 配置。
- Hub 受管模型已进入有效 Registry 且没有有效个人供应商时，可复用现有默认选择并完成欢迎页。
- 手动表单始终可用；用户开始输入或操作后，不因后台受管模型到达而打断表单。
- 已有有效个人供应商时保留个人连接流程；它不影响监督器继续同步 Hub 模型。
- 只读取本地/既有 Host 的 View，不等待 Hub 请求；无缓存、Hub 故障、空配置均静默显示手动表单。
- 不显示 Hub 失败警告，不记 Hub 故障 warn/error。真实模型由用户主动对话或连接测试验证，错误沿用现有模型提示。
- 自动完成只修改既有登录偏好并调用已有完成入口，不拥有 workspace、会话、任务或 Hub 事实。

## 事件顺序

```mermaid
sequenceDiagram
  participant Owner as 安装级监督器
  participant Registry as 既有 Host Registry
  participant Hook as 欢迎页服务 Hook
  participant UI as 手动表单
  Owner->>Registry: 发布只读受管源
  Registry-->>Hook: 已应用的 Settings View
  Hook->>Registry: 读取当前 Model Selection View
  Hook->>Hook: 校验仍可用且用户未开始手动操作
  Hook-->>UI: 沿用已有偏好与完成入口
```

## 验收

新增测试和所有证据放在 `.agent-runtime`。

- 无 Hub、Hub 停机、空快照：手动表单可用，无 Hub 警告或阻塞。
- 初始或延迟到达的有效受管模型：不复制到个人层，默认选择正确，进入已有工作区流程。
- 用户输入期间到达配置、卸载、重复事件、过期模型 View：不抢走表单，不重复完成，不应用旧模型。
- 有个人供应商时持续受管同步仍有效，个人选择与数据保留。
- 打包版与干净 Sandbox 实际验证自动进入、手动入口、只读设置、更新和删除。

旧 `/api/v1/client/provider-presets` 接口保留供前一版本客户端兼容；本版欢迎页不使用它。
