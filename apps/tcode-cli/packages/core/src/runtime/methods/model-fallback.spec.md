# 备用模型自动续跑

当前会话选中的模型是这一回合的主模型。工作区可以另存一条有序备用链，最多 3 个，身份键是 `workspaceIdentity?.trim() || workspacePath`。

## 所有者

- 备用链的持久事实在 AppSettings.`modelFallbackByWorkspace`。设置页写入，会话创建和 `setModelFallbackChain` 把它交给当前 runtime。
- 这一回合实际使用的模型属于 turn loop 的 `state.model`。换模型只发生在同一次 turn 的下一次 model step，不新开回合，也不回滚已经写入的工具结果。
- 换成功后，runtime 把会话选型改成备用模型并发布 `ModelSelected`（`origin: "turnFallback"`）。输入栏因此显示实际模型；下一条用户消息也用它，直到用户再选。

## 何时换

同一模型的请求重试先在 adapter 里用完。最终错误仍抛到 turn step 时才考虑备用。

可换原因：`timeout`、`stream_idle_timeout`、`stale_connection`、`rate_limited`、`provider_overloaded`、`server_error`。没有 reason 时，HTTP 429 视为限流，408/504 视为超时，其余 5xx 视为服务端错误。

不换：取消、鉴权失败、鉴权刷新、上下文超限、非法请求（含内容拒绝）、本地未配置、代理和 TLS 错误。原因不明也不换。

备用链按顺序取下一个，跳过当前模型和本回合已经试过的模型。某个备用模型无法启用时（见下），继续取链里的下一个；全部无法启用时保持原错误，不改选型。

## 启用选型与思考档位

模型工厂只接受带思考档位的完整选型，缺档位会直接拒绝创建。备用链只保存 `providerId` 和 `modelId`，所以启用时由 turn loop 补档位，规则固定：

1. 主模型当前档位在备用模型声明的档位集合里：沿用。
2. 否则取备用模型声明的最高档，与用户主动选模型时补齐的规则一致。
3. 宿主没有提供模型目录端口时只能沿用主模型当前档位；备用模型不接受就按无法启用处理。

备用模型声明的档位来自 `ModelCatalogPort.listModels()` 的现读视图。目录里查不到备用模型，或条目带 `disabledReason` 时，不再尝试创建，直接按无法启用处理。

换成功后写入会话选型、`ModelSelected` 和日志的都是补齐后的实际档位。

## 无法启用时的提示

无法启用的原因必须让用户看见。链里所有候选都无法启用时，turn 仍以原错误失败，并在错误消息末尾追加一行“备用模型未能启用：<供应商>/<模型>（原因）”，同时写 warn 日志 `model.fallback.create_failed`，带上目标模型、尝试的档位和底层错误。链里后面的候选成功启用时只写日志，不追加提示。

## 设置页的作用范围

备用链以工作区为键保存（`modelFallbackByWorkspace`，键为 `workspaceIdentity?.trim() || workspacePath`），同一份清单只对该项目的会话生效。设置 → 常规里的备用模型区域必须写明当前清单属于哪个项目（`settings.modelFallback.scope`），换到另一个项目后列表为空是正常现象，不是丢失。

## 事件顺序

```text
model step 失败（可换）
  → 丢弃这次尚未提交工具结果的 assistant 占位
  → state.model 换成下一个备用
  → 持久化会话选型 + ModelSelected(turnFallback)
  → 投影更新 config，并带 modelTransition
  → 同一 turn 的下一次 model step 用新模型，历史工具结果仍在
  → 渲染端收到实时 modelTransition：提示已切换，输入栏草稿对齐到实际选型
```

输入栏草稿的跟随规则（触发、条件、不覆盖用户另选）见 `packages/ui/src/v4/composer/composerModelSubmission.spec.md`。

`modelSelectionScope === "execution"` 的执行锁只改本 loop 的 `state.model`，不改用户保存的会话选型，也不发切换事件。

桌面实时链路和手机重放都消费同一条 `ModelSelected`。手机从快照里的 config 与 modelTransition 恢复，不另建一条业务队列。
