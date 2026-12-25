# App 控制模型引用选择

## 职责与边界

`createSession` 与 `sendToSession` 的 `model` 输入由 `executionHelpers.ts` 的 `resolveAppModelSelection` 统一解析。它只读取 Provider View，返回完整的 `ModelSelection`，不保存状态。最终仍由 Provider View、可见性和选项校验决定模型能否执行。

模型引用可以是 `modelId`、`providerId/modelId`，也可以在模型引用后追加一个 `$<level>` 指定推理档位。模型 ID 允许包含 `/` 和 `$`，Provider ID 允许包含 `$`。

## 解析与失败规则

1. 从第一个 `/` 之后开始识别推理档位分隔符。输入没有 `/` 时从开头识别。分隔符搜索区之前的 `$` 属于 Provider 或字面模型标识，不计入后缀语法。
2. 搜索区内没有 `$` 时，整串按字面引用精确匹配唯一的 `modelId` 或 `providerId/modelId`。
3. 搜索区内只有一个 `$` 时，同时计算字面引用 `$` 和「档位前引用 + `$<level>`」两种解释。字面引用保持完整 ID 兼容，档位解释必须唯一匹配可见 Provider 下的一个模型，并使用该模型声明的档位拼写。
4. 搜索区内 `$` 位于开头、紧跟 Provider 分隔 `/`、位于输入末尾或出现多次时，返回 `invalid_input`。对应文案继续区分 `cannot start with`、`cannot end with` 和 `more than one`。这些语法错误优先于字面匹配。
5. 字面解释与合法档位解释同时成立时返回 `invalid_input`，不得替调用方选择其中一个。裸模型 ID 跨 Provider 不唯一时也不得静默选择。
6. 档位优先精确匹配，忽略大小写匹配必须唯一。档位非法时列出该模型的合法档位，无档位模型要求省略后缀。解析结果仍须通过 Provider 可见性和 `validateModelSelectionOptions`，否则返回 `unavailable`。

## 验收场景

| 输入                                    | 期望                                                           |
| --------------------------------------- | -------------------------------------------------------------- |
| `p$1/m$high`                            | 选择可见自定义 Provider `p$1` 的模型 `m`，档位 `high`          |
| `p$1/m`                                 | 选择完整字面引用 `p$1` / `m`，采用默认档位                     |
| `p$1/foo$bar`                           | 无同名模型与合法档位冲突时，选择完整字面模型 `p$1` / `foo$bar` |
| `$high`、`p1/$high`                     | `invalid_input`，提示档位不能以 `$` 开头                       |
| `GLM-5.4$`                              | `invalid_input`，提示档位不能以 `$` 结尾                       |
| `GLM-5.4$high$low`                      | `invalid_input`，提示不能有多个 `$` 分隔符                     |
| `org/model$low`、`p1/org/model$high`    | 继续保持无前缀和带 Provider 前缀的斜杠模型引用兼容             |
| 隐藏 Provider、非法档位、双解释同时成立 | 分别返回不可执行、非法档位或歧义错误，不静默选择               |
