# 固定插件缓存的完整性与恢复

现有 seed 锁、安装目录事务、suppression 和禁用配置保持唯一所有者。当前 marker 的 hash/version 只证明来源版本，不能证明缓存文件仍存在。复用缓存前必须检查固定 seed 源 files 每个声明路径存在且是文件，并满足插件 manifest 名称和 requiredSeedPaths；不在每次启动重算缓存 SHA，不遍历未声明目录。

声明文件缺失或被目录替代时，沿同一固定源、临时目录和 rename 事务重新播种；不从公网补齐，也不能因为恢复而启用被用户禁用或抑制的插件。完整且 current 的缓存保持不写；并发仍沿既有锁与竞争赢家校验处理。

旧版本 fallback 继续使用 manifest 和 requiredSeedPaths 的可用性合同，不扩大成必须满足新版本所有文件；required 路径必须为文件。来源入口与 bundle 目录可用于解析随包执行资源，用户 cwd 仅保留原插件开发候选语义，不能成为随包 npm 的来源。

已存在目标无法 rename 且明确返回 EXDEV 时，沿官方 overlayfs 处理：在既有 seed 锁内先移除 marker，再移除该目标，最后推广完整临时目录。该分支没有本次 backup，不把 EXDEV 加入瞬时重试；推广仍失败时，只可沿原协议使用有效旧版本 fallback。Windows 故障注入只证明分支及真实文件事务，不代表已在 overlayfs 实测。

本轮新增固定源包括 Guide 0.3.0 的六项诊断/配置技能，以及 Android/iOS 各自的 MCP dist、技能与命令；后两者和旧会话恢复插件默认关闭。构建缺少声明的生产输入时必须失败，不能生成看似可用的残缺缓存。

Image Search 不属于本地内置插件定义和默认启用集合，不因旧缓存、开发候选目录或新固定源重新播种及自动注入。历史用户插件配置仍按原 schema 读取，不引入官方 MCP 或账号链路。

官方插件运行入口由固定definition声明；四个办公包明确使用dist/server.mjs。manifest重写、current marker复用和新播种都采用同一声明，不从可能被旧版本错误重写的缓存args推断。其余插件缺省继续使用原dist/mcp/server.js，保留既有plugin-host启动方式和Node模式环境；不因修复入口重新启用禁用或抑制插件。
