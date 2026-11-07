# 离线技能发布与安装

管理员进入 Hub「技能市场」，为 Archify 或 UI UX Pro Max 点击「准备上游最新版本」。Hub 固定源提交、下载未经修改的技能文件和 Windows x64 运行时，生成待发布离线包。准备失败不影响当前发布。先在测试 Hub 和隔离终端完成运行验证，再确认验证并发布；正式终端只通过 Hub 安装，不连接 GitHub、npm 或 Python 官网。

客户端进入「设置 → 技能 → 个人技能 → 从 Hub 安装技能」，选择安装或更新。无需预装 Node.js、Python。下载和逐文件校验完成后才激活；个人同名技能不自动覆盖。下架不删除终端已有内容。升级和卸载成功后，不再被技能入口引用的旧版本目录会自动回收，包括旧版本遗留的残留目录；旧版本进程仍占用文件导致删除失败时只记录日志，下一次安装或卸载时重试。首次支持 Windows x64，其他平台显示不支持。

Archify 的独立运行环境设置 `ARCHIFY_UPDATE_CHECK_DISABLED=1`，关闭上游提供的更新检查。Archify 生成图后的浏览器检查（browser-check）不随包带浏览器，使用终端已安装的 Chrome/Chromium，或 `ARCHIFY_CHROME` 指向的浏览器；终端没有可用浏览器时该检查无法运行，这一情形没有实测。UI UX Pro Max 的脚本使用随包 Python 标准库。安装时保留原目录结构，加载技能时解析路径变量；上游文件内容不变。技能、运行环境及记录位于用户 `.tcode/hub-skills`，原有技能发现入口位于 `.tcode/skills`。不修改系统 PATH。

## 其他技能与依赖

准备目录应包括 `source/` 下的原始技能及 `runtime/` 下的目标平台运行时。清单为 JSON 对象，包含 `manifest`（格式见 `apps/tcode-hub/offline-skills.spec.md`）、可选 `npmPackages` 和 `pythonPackages`。依赖必须指定完整版本，例如 `some-package@1.2.3` 或 `some_package==1.2.3`；`offlineVerified: true` 是发布者对依赖完整性的声明，发布前仍需实际离线运行验证。

使用 Hub 的 `skill build <准备目录> <清单.json> <输出.tcode-skill>` 生成离线包，再通过管理页上传或 `skill import <离线包>` 登记。所有来源文件与最终包都有 SHA256；清单记录源提交、平台、运行时及依赖。打包不修改准备目录中的技能源文件。

npm 依赖默认从 `http://192.168.9.164:8081/repository/npm-group/` 获取，禁用安装脚本、审计和更新提示，保存锁文件和完整传递依赖。需要原生构建或安装脚本的包会拒绝自动准备，应在 Windows x64 独立准备成完整目录并验证后上传。运行准备命令的机器需有 npm；Windows 可在清单的 `npmExecutable` 指定 npm-cli.js 的绝对路径。

Python 依赖默认从内网仓库的标准索引 `http://192.168.9.164:8081/repository/python-pip/simple/` 获取，下载 Python 3.13 / win_amd64 的完整 wheel 闭包。准备机器需有 Python 和 pip；可通过 `pythonExecutable` 指定。带额外安装步骤的 wheel 会拒绝自动处理，需在目标环境准备后上传。终端安装不执行 pip 或 npm，缺少依赖的包不能作为完整离线包发布。

需要访问外部服务、在线字体或远程资源的技能不因“安装包离线”自动变为可离线使用。管理员须准备这些资源或确认该功能可在内网使用；不能通过改写上游源码隐瞒依赖缺口。新来源版本每次重新准备并验证。

## 发布验证

至少检查：在无 Node/Python 的隔离 Windows x64 环境安装；断开外网后执行实际功能；原始文件摘要一致；路径包含中文和空格；安装中断重试；新旧版本切换；个人同名冲突；卸载；Hub 下架；错误摘要和不支持平台。保留验证记录后再发布到生产 Hub。

## 镜像随包技能的验证记录

`package:image` 默认使用 Git 中的 `apps/tcode-cli/dependencies/hub-skills`，不需要复制其他构建机的运行目录。目录内保留两个真实已发布包、来源与许可证清单及实际执行生成的 `verification.json`。`scripts/source-assets.mjs` 是唯一校验入口：检查固定包的长度、SHA-256、来源提交、许可证及验证记录摘要，缺失或损坏直接失败。管理员显式设置 `TCODE_HUB_SKILLS_DIR` 时仍可覆盖输入目录，至少包含 `archify.tcode-skill`、`ui-ux-pro-max.tcode-skill` 与 `verification.json`，沿用包摘要与离线实测声明门禁。

更换固定输入时的准备与验证流程：

1. 优先从 Hub 公开下载接口取回已发布的准确版本，保留原字节与登记摘要。需要新版本时才通过管理页准备和导出；准备固定的是当时的上游提交，不能用其覆盖同版本已发布字节。
2. 独立核对上游固定提交：技能源文件对照 Git blob 摘要或同一提交的原始压缩包条目，`node.exe` 对照官方 SHASUMS256，Python 嵌入包对照 python.org 原始 ZIP。Python 嵌入包只有两处声明过的调整：`python313._pth` 与新增的 `runtime/python/sitecustomize.py`。
3. 把包展开到含中文和空格的隔离路径，使用包内 Node/Python 执行实际功能，执行前后逐文件比对原内容。记录网络限制的实际方式、浏览器门禁和客户端安装维护是否执行，不能把部分验证写成全部通过。
4. 由实际输出生成 `verification.json` 并保存原始记录。打包门禁只验证记录身份与声明，不替代人工复核其证据。

已知限制与观察：

- 当前固定输入是 Archify 3.0.1（提交 `7f483b61e8f68d0d5c3219d2c943c5381c8db0b1`）及 UI UX Pro Max 1.0.0-50d8a7de0900（提交 `50d8a7de0900119855614541f15a1a616691eb33`），来自 Hub 真实已发布包，未修改同版本字节。
- 本轮 Windows x64 使用随包运行时执行了 Archify 十个示例的 validate、deliver、check 共三十项，以及 UI UX Pro Max 十二领域、三技术栈、设计系统共十六项；原始文件均未变化。标准 Node/Python 网络入口被 QA 拒绝并记录，未观察到连接尝试；这不是网卡级断网证明。Archify browser-check 与最终客户端安装维护矩阵尚未执行。
- Archify 的 browser-check 只自动识别 Chrome/Chromium，或读取 `ARCHIFY_CHROME`。历史 Edge 验证需要显式指向 `msedge.exe`，客户端不设置该变量；不能把历史另一版本的结果当成当前固定包通过。
- UI UX Pro Max 的随包 Python 首次运行会在 `runtime/python/__pycache__/` 写入 `sitecustomize` 的字节码缓存（禁止字节码的开关由该文件自己设置，对它本身已经太晚）；上游原始文件与运行时原有文件均未改动。
- Hub 的准备流程在清单里固定写 `offlineVerified: true`，这是声明，不是测量。
- 上文「发布验证」清单中的客户端安装中断、新旧版本切换、个人同名冲突、卸载、Hub 下架、错误摘要及不支持平台不能由脚本执行证明替代；发布前按本轮实际产物保留相应证据。

<!-- upstream-sync-aac475 -->

## 聚合文档与 Visualize 随包内容

Word、PDF、PPT、Excel 已分别由 Documents、PDF、Presentations、Spreadsheets 四个插件提供完整生产技能和查看器。原 document-skills 0.1.9 保留兼容入口及旧命令路由，不重复注入生产技能；四插件已有显式启停优先，旧聚合状态按兼容规则派生。各包 references/upstream-source.json 记录来源、原始及适配哈希，许可随包保留。路由、离线环境检查、LibreOffice 隔离及用户模型选择继续沿用本项目规则。

测试资料和四种格式的生成、编辑、渲染与结构检查记录进入 .agent-runtime。本轮生产验证使用隔离 QA Node/Python 依赖及仅提取到任务目录的 LibreOffice，不随产品安装；终端执行相应生产脚本时仍需准备所需本地依赖或离线介质。生产库运行、查看器交互和真实模型路由是不同证据，不能互相替代。视觉判断工具没有显式配置的模型时不额外联网；环境修复脚本不能自动下载安装依赖。

Visualize 的固定 vendor 资源由 manifest 锁定版本、文件与许可哈希，Desktop 与独立导出共用同一内容。生成页面在额外网络关闭时也可使用这些随包资源；缺少资源不会回退到 CDN。更新技能内容、清单、required seeds 和打包资产检查要保持一致。

<!-- aac475-final-notes -->

PDF 的 form.fill 使用 pikepdf 处理字段及 PyMuPDF 更新文本和选项的显示外观，勾选框保留原文件的矢量状态。缺少依赖会明确提示使用离线介质，不自动安装。Office 转 PDF 使用隔离的 LibreOffice 用户目录和临时输出；只有新转换成功才替换目标，失败保留已有文件。Excel 的范围扫描按行数乘列数计算单元格数量，横向和矩形范围与纵向范围使用同一规则。
