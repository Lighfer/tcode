# 远端运行资源构建与交付

Windows客户端的WSL、Docker和SSH继续使用原远端server/Agent部署机制。现有目标为linux-x64、linux-arm64、darwin-x64、darwin-arm64；它们是远端Node和组件包，不是对应系统的桌面安装包。本轮只有本机Linux x64可实际执行，其他目标只核归档/架构/完整性，不能声称实机通过。

## 唯一输入与兼容边界

- Node版本与mise.toml固定24.14.0一致，不用CLI或descriptor改版本掩盖旧22运行时。Git保存官方URL、长度、SHA-256、提取Node二进制长度/摘要和许可证来源元数据；Node下载缓存是明确的普通工具输入，不把普通Node下载缓存固化进产品源码。
- scripts/source-assets.mjs唯一解析并验证该固定元数据；门禁不依赖本机下载缓存或自动联网。prepare-prebuilds按明确声明下载/镜像准备，归档验证后解包，缓存Node也必须匹配固定binary摘要，不能因exists就把22标为24。
- Server 负责远端凭据读写。已绑定系统凭据库的目录不能切换到文件密钥。每个 `server-bundle` 保留 `server` 挂载点，包含同一份服务入口、许可声明、`@napi-rs/keyring` 和对应系统架构的原生包。开发态直接上传和 Hub 部署都按目标平台取文件。平台不同的包按实际内容摘要区分。
- 远端先安装 Node，再安装 Server 的原生依赖和入口，全部成功后记录组件摘要。只更新 Server 自有的两个包目录，保留其他模块。旧归档未提供模块时保持原有文件密钥使用条件；有目录却缺少必需文件时失败，不能替换用户密钥或伪造成功。验收检查四份归档仅含对应平台的模块，Linux x64 在隔离目录从部署后入口解析并加载原生包，不调用真实凭据库。
- 复用OFFICIAL_RUNTIME_PLUGIN_ASSETS和OFFICIAL_CONTENT_PLUGIN_ASSETS以及原stageOfficialContentPlugins，暂存整个适用插件目录与每个required文件。新增普通技能、四Office和当前NodeREPL资产不改变远端Browser/CUA准入；Android/iOS继续默认关闭并检查目标系统SDK，无自动安装/联网。
- 固定完整npm11.9.0沿stageBundledNpm写glm/<platform>/node-runtime/npm；新包必须有package.json、bin/npm-cli.js、bin/npx-cli.js、LICENSE和完整依赖。不得使用构建机hoisted npm或QA目录作为产品回退。
- CJS Agent按入口相对路径读取provider/tcode-builtin.json，不把规则内嵌进CJS。远端stage复用stageBuiltinProviderConfig，从同一正式config/provider源经Release校验复制；新glm归档必须包含此文件，部署到agents/glm/provider。旧归档缺整个provider目录可兼容；已存在但缺文件或无效必须失败，不借用仓库相对路径或QA环境变量。
- server部署由原Installer安装完整packages目录，不维护第二份新插件名单。旧归档仅有Browser内容仍沿旧required合同，缺整个npm目录可兼容；新目录存在而缺件、校验/权限/网络失败必须失败，不能写成功标记。

## 构建和发布

原prepare-prebuilds入口仍负责目标Node、当前server CJS、同源CLI/插件、node-pty与原native-search、声明，以及内容寻址组件tar。server/glm必须来自本轮稳定源码，不能因语义前缀没变就复用旧字节；组件版本由原semanticPrefix+tar摘要生成，descriptor前缀不作为跳过内容更新的依据。旧组件归档不可覆盖。

发布根仍为Hub static/zcode/electron/releases：manifest放<版本>/manifest-<platform>.json（目录名与桌面版本号一致）；组件保原artifactPath，components目录位于releases/components。不能误放zcode/electron/components，不能只升级Hub镜像而漏/data静态资源。先写全部归档，最后写引用它们的manifest；HTTP取回并核SHA后才能作为交付。无生产上传授权，本轮只输出本地分发目录与操作说明。

## 验收

先保留旧缺npm/内容和Node22的有效反例，再验证：固定Node元数据/篡改门禁、四目标归档结构/架构、stage逐required文件且目录不能冒充文件、四Office完整dist与固定npm、旧Browser-only归档兼容、新npm缺件明确失败。真实Linux x64通过原Hub manifest→组件SHA下载→Installer→实际server/Agent启动，使用隔离HOME验证普通查询、Node/npm与MCP，不用直接执行QA bundle替代生产部署。Browser/CUA远端拒绝保持，其他目标不执行原生。

源码还原与最终Desktop/Hub共用一次冻结snapshot和锁依赖；不在主仓和副本重复同源完整构建。原版native/CUA0.6.5和未变化candidate5保持原字节。
