# 模型连通性失败分类

## 行为

Provider设置始终使用本机Host。连通性测试优先使用调用方已选定的本机cwd；只有远端项目且没有本地tab时，经本机fileService.ensureConversationWorkspace解析并创建既有对话目录，再使用该目录测试。普通本机路径已明确时不增加此前置调用。空本机cwd同样沿该入口恢复，禁止把远端workspacePath当本机cwd；解析失败返回现有本地工作区不可用原因，不发送模型探测，也不创建隐藏项目或访问官方账号。

设置里的「测试模型」和首次欢迎页的继续（当前版本欢迎页没有入口，见 `packages/ui/src/login/loginHubPresets.spec.md`），都把探测失败分成三类再给用户看：

- Key：401 / 403、无效密钥、认证失败。提示核对 API Key。
- 接口地址：DNS、拒绝连接、超时、证书、未配置 endpoint。提示核对地址、网络或代理。
- 模型：模型不存在或默认模型不可用。提示改模型名；欢迎页可以先跳过。

认不出的原文保持原样，不编成这三类。`provider-unavailable` / `model-unavailable` 仍用设置页已有资格文案，不经过自由文本分类。

## 所有者

`classifyModelConnectivityFailure` 与 `resolveConnectivityFailureCopy` 只读错误文本和已有 code，不发请求、不写配置。

## 验收

- `401`、`invalid api key` 归为 Key。
- `ENOTFOUND`、超时归为接口地址。
- `model_not_found` 归为模型。
- 空文本和无法识别的句子保持 other，界面显示原文或通用失败。
