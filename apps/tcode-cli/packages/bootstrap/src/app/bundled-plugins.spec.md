# 固定插件缓存的完整性与恢复

现有 seed 锁、安装目录事务、suppression 和禁用配置保持唯一所有者。当前 marker 的 hash/version 只证明来源版本，不能证明缓存文件仍存在。复用缓存前必须检查固定 seed 源 files 每个声明路径存在且是文件，并满足插件 manifest 名称和 requiredSeedPaths；不在每次启动重算缓存 SHA，不遍历未声明目录。

声明文件缺失或被目录替代时，沿同一固定源、临时目录和 rename 事务重新播种；不从公网补齐，也不能因为恢复而启用被用户禁用或抑制的插件。完整且 current 的缓存保持不写；并发仍沿既有锁与竞争赢家校验处理。

旧版本 fallback 继续使用 manifest 和 requiredSeedPaths 的可用性合同，不扩大成必须满足新版本所有文件；required 路径必须为文件。来源入口与 bundle 目录可用于解析随包执行资源，用户 cwd 仅保留原插件开发候选语义，不能成为随包 npm 的来源。

已存在目标无法 rename 且明确返回 EXDEV 时，沿官方 overlayfs 处理：在既有 seed 锁内先移除 marker，再移除该目标，最后推广完整临时目录。该分支没有本次 backup，不把 EXDEV 加入瞬时重试；推广仍失败时，只可沿原协议使用有效旧版本 fallback。Windows 故障注入只证明分支及真实文件事务，不代表已在 overlayfs 实测。

本轮固定源包括 Guide 0.3.1 的六项诊断/配置技能，以及 Android 0.1.3、iOS 0.1.1 各自的 MCP dist、技能与命令；Android、iOS 和旧会话恢复插件默认关闭。Android 的 `android-dev` 技能与命令引用 `skills/android-dev/INSTALL_ENVIRONMENT.md`，bootstrap 与桌面、远端资产清单必须将其列为必选。构建缺少声明的生产输入时必须失败，不能生成看似可用的残缺缓存。

内置插件的 `package.json`、`.tcode-plugin/plugin.json`、MCP 自报版本和 bootstrap definition 版本必须一致。上游清单版本相同但 TCode 本地行为或说明发生变化时，通过补丁升版进入新的版本缓存目录并触发既有 seed 升级，不为同版本内容另建摘要或启动时全量哈希。iOS Simulator 从 0.1.0 升至 0.1.1，TCode Guide 从 0.3.0 升至 0.3.1；旧版本缓存只保留可用性回退，不能被新定义判定为 current。

Browser Use 的 `docs/chrome-extension.md` 已被 `documents.json` 注册为扩展后端说明，在 bootstrap definition、桌面与远端资产清单和 SEA 资产清单中都必须列为必选。缺少该文件时，bootstrap seed、桌面或远端 staging、SEA 资产采集都必须失败，不能生成可启动但缺少后端说明的插件缓存。

四个办公包的生产技能、查看器技能、环境准备说明和 LibreOffice 启动输入属于同一固定内容单元。`documents`、`pdf`、`presentations`、`spreadsheets` 必须分别在 bootstrap definition 与桌面、远端资产清单中要求各自的 `skills/{format}-viewer/SKILL.md`、`skills/{format}/env_setup/setup.md`，以及 `scripts/tcode_libreoffice.py`、`scripts/libreoffice-profile/user/registrymodifications.xcu`、`scripts/libreoffice-profile/user/basic/script.xlc`、`scripts/libreoffice-profile/user/basic/dialog.xlc`、`scripts/libreoffice-profile/user/basic/Standard/script.xlb`、`scripts/libreoffice-profile/user/basic/Standard/dialog.xlb`、`scripts/libreoffice-profile/user/basic/Standard/TCode.xba` 七份启动输入。staging 仍按顶层白名单复制整个 `skills` 与 `scripts` 目录并逐项验证副本文件，源文件缺失即失败，不回退到旧缓存或不完整的文件集合。

Image Search 不属于本地内置插件定义和默认启用集合，不因旧缓存、开发候选目录或新固定源重新播种及自动注入。历史用户插件配置仍按原 schema 读取，不引入官方 MCP 或账号链路。

官方插件运行入口由固定definition声明；四个办公包明确使用dist/server.mjs。manifest重写、current marker复用和新播种都采用同一声明，不从可能被旧版本错误重写的缓存args推断。其余插件缺省继续使用原dist/mcp/server.js，保留既有plugin-host启动方式和Node模式环境；不因修复入口重新启用禁用或抑制插件。
