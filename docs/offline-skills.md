# 离线技能发布与安装

管理员进入 Hub「技能市场」，为 Archify 或 UI UX Pro Max 点击「准备上游最新版本」。Hub 固定源提交、下载未经修改的技能文件和 Windows x64 运行时，生成待发布离线包。准备失败不影响当前发布。先在测试 Hub 和隔离终端完成运行验证，再确认验证并发布；正式终端只通过 Hub 安装，不连接 GitHub、npm 或 Python 官网。

客户端进入「设置 → 技能 → 个人技能 → 从 Hub 安装技能」，选择安装或更新。无需预装 Node.js、Python。下载和逐文件校验完成后才激活；个人同名技能不自动覆盖。下架不删除终端已有内容。首次支持 Windows x64，其他平台显示不支持。

Archify 的独立运行环境设置 `ARCHIFY_UPDATE_CHECK_DISABLED=1`，关闭上游提供的更新检查。UI UX Pro Max 的脚本使用随包 Python 标准库。安装时保留原目录结构，加载技能时解析路径变量；上游文件内容不变。技能、运行环境及记录位于用户 `.tcode/hub-skills`，原有技能发现入口位于 `.tcode/skills`。不修改系统 PATH。

## 其他技能与依赖

准备目录应包括 `source/` 下的原始技能及 `runtime/` 下的目标平台运行时。清单为 JSON 对象，包含 `manifest`（格式见 `apps/tcode-hub/offline-skills.spec.md`）、可选 `npmPackages` 和 `pythonPackages`。依赖必须指定完整版本，例如 `some-package@1.2.3` 或 `some_package==1.2.3`；`offlineVerified: true` 是发布者对依赖完整性的声明，发布前仍需实际离线运行验证。

使用 Hub 的 `skill build <准备目录> <清单.json> <输出.tcode-skill>` 生成离线包，再通过管理页上传或 `skill import <离线包>` 登记。所有来源文件与最终包都有 SHA256；清单记录源提交、平台、运行时及依赖。打包不修改准备目录中的技能源文件。

npm 依赖默认从 `http://192.168.9.164:8081/repository/npm-group/` 获取，禁用安装脚本、审计和更新提示，保存锁文件和完整传递依赖。需要原生构建或安装脚本的包会拒绝自动准备，应在 Windows x64 独立准备成完整目录并验证后上传。运行准备命令的机器需有 npm；Windows 可在清单的 `npmExecutable` 指定 npm-cli.js 的绝对路径。

Python 依赖默认从内网仓库的标准索引 `http://192.168.9.164:8081/repository/python-pip/simple/` 获取，下载 Python 3.13 / win_amd64 的完整 wheel 闭包。准备机器需有 Python 和 pip；可通过 `pythonExecutable` 指定。带额外安装步骤的 wheel 会拒绝自动处理，需在目标环境准备后上传。终端安装不执行 pip 或 npm，缺少依赖的包不能作为完整离线包发布。

需要访问外部服务、在线字体或远程资源的技能不因“安装包离线”自动变为可离线使用。管理员须准备这些资源或确认该功能可在内网使用；不能通过改写上游源码隐瞒依赖缺口。新来源版本每次重新准备并验证。

## 发布验证

至少检查：在无 Node/Python 的隔离 Windows x64 环境安装；断开外网后执行实际功能；原始文件摘要一致；路径包含中文和空格；安装中断重试；新旧版本切换；个人同名冲突；卸载；Hub 下架；错误摘要和不支持平台。保留验证记录后再发布到生产 Hub。

## 镜像随包技能的验证记录

`package:image` 只接受 `TCODE_HUB_SKILLS_DIR` 指向的目录：`archify.tcode-skill`、`ui-ux-pro-max.tcode-skill` 与 `verification.json`。后者按技能 ID 记录 `sha256`（必须等于包文件的摘要）、`offlineExecution` 与 `originalFilesUnchanged`（都必须为 `true`），其余字段（版本、源提交、验证方法、已覆盖与未覆盖的范围、限制）供人审阅。打包脚本只核对摘要与两个布尔值，不核对证据本身，所以这两个值只能由真实验证结果得出，不能手写。

目录的生成与验证流程（构建机联网，验证环境断网）：

1. 在开发机用 Hub「准备上游最新版本」生成待发布包，经管理接口 `GET /admin/api/skills/<id>/draft/<sha256>` 导出并核对摘要。准备固定的是当天的上游默认分支提交，不是此前发布过的版本，所以每次都要重新验证。
2. 独立重新下载上游文件，与包内文件逐个比对：技能源文件按上游同一提交的原始内容（Git blob 摘要或原始压缩包条目），`node.exe` 对照官方 SHASUMS256，Python 嵌入包对照 python.org 发布的 MD5 与大小。Python 嵌入包只有两处声明过的调整：`python313._pth` 被改写，并新增 `runtime/python/sitecustomize.py`。
3. 在禁用网络、没有 Node/Python/npm 的 Windows 沙盒里，把包展开到含中文和空格的路径，用包内运行时实际执行：Archify 的 10 类示例各跑完 validate、deliver、check、browser-check 四道门禁；UI UX Pro Max 跑设计系统、各检索领域和技术栈检索；执行前后比对文件摘要。
4. 由验证结果生成 `verification.json`，并保留沙盒的原始输出作为证据。

已知限制与观察：

- Archify 的 browser-check 门禁只自动识别 Chrome/Chromium，或读取环境变量 `ARCHIFY_CHROME`。只有 Edge 的终端上，`finalize` 因该门禁被跳过而以退出码 2 结束；把 `ARCHIFY_CHROME` 指向 `msedge.exe` 后全部通过。客户端不设置这个变量，这个差异尚未处理。
- UI UX Pro Max 的随包 Python 首次运行会在 `runtime/python/__pycache__/` 写入 `sitecustomize` 的字节码缓存（禁止字节码的开关由该文件自己设置，对它本身已经太晚）；上游原始文件与运行时原有文件均未改动。
- Hub 的准备流程在清单里固定写 `offlineVerified: true`，这是声明，不是测量。
- 沙盒验证只覆盖上面的步骤 1 至 4。上文「发布验证」清单中的安装中断重试、新旧版本切换、个人同名冲突、卸载、Hub 下架、错误摘要和不支持平台没有在这一流程里执行；沙盒是 Windows 10 企业版映像，不是 Windows 11 或真实终端。这些项目在发布到生产 Hub 前仍需逐项完成。

<!-- upstream-sync-aac475 -->

## 聚合文档与 Visualize 随包内容

document-skills 的 Word、PDF、PPT、Excel 内容同步 ZCode 目标提交的 0.1.8，仍为一个插件、一个启停入口。各内容来源、原文件和适配文件哈希位于包内 references/upstream-source.json，实际许可文本随包保留。路由、离线环境检查、LibreOffice 隔离及用户模型选择继续沿用本项目规则。

测试资料和四种格式的生成、渲染、截图、结构检查记录进入 .codex-runtime。脚本可执行、生成成功、页面布局验证和真实模型判断是不同证据，不能互相替代。视觉判断工具没有显式配置的模型时不额外联网；环境修复脚本不能自动下载安装依赖。

Visualize 的固定 vendor 资源由 manifest 锁定版本、文件与许可哈希，Desktop 与独立导出共用同一内容。生成页面在额外网络关闭时也可使用这些随包资源；缺少资源不会回退到 CDN。更新技能内容、清单、required seeds 和打包资产检查要保持一致。

<!-- aac475-final-notes -->

PDF 的 form.fill 使用 pikepdf 处理字段及 PyMuPDF 更新文本和选项的显示外观，勾选框保留原文件的矢量状态。缺少依赖会明确提示使用离线介质，不自动安装。Office 转 PDF 使用隔离的 LibreOffice 用户目录和临时输出；只有新转换成功才替换目标，失败保留已有文件。Excel 的范围扫描按行数乘列数计算单元格数量，横向和矩形范围与纵向范围使用同一规则。
