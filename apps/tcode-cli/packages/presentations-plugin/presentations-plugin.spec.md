# Presentations 插件技能与离线边界

## 能力与所有者

- `skills/pptx/SKILL.md` 负责演示文稿创建、编辑与渲染检查；`skills/pptx-viewer/SKILL.md` 只说明查看面板中的幻灯片与形状讨论。
- 查看工具与只读状态由 `office-runtime` 持有；`pptx-viewer` 使用 `slide:N[-M]` 与 `slide:N/shape:ID` 锚点，不声称可编辑原演示文稿。
- PPTX 转 PDF 与逐页预览使用插件根目录的 `scripts/tcode_libreoffice.py` 统一入口，启动器每次创建隔离 profile 并发现本机 LibreOffice。

## 离线边界

- `skills/pptx/env_setup/setup.md` 必须是纯离线依赖准备说明，不出现 Homebrew、apt、winget、curl 等在线安装命令。
- 缺少 LibreOffice、Poppler 或 Node 依赖时，只报告缺项与未完成的渲染检查，由管理员从离线介质准备；不自动下载或安装。
- 不能把未渲染的演示文稿描述为已完成版式验证；用户同意后才可使用本机已有的其它演示程序，并说明渲染差异。

## 渲染时序

```text
Skill 渲染/导出示例
        │
        ▼
python <插件目录>/scripts/tcode_libreoffice.py run -- --convert-to pdf ...
        ├─ check/no local LibreOffice ──▶ 非零退出并提示离线准备，不下载依赖
        │
        ▼
本机 LibreOffice + 隔离 profile ──▶ 生成 PDF
        │
        ▼
pdftoppm（本机 Poppler）──▶ 逐页 PNG ──▶ 检查实际渲染结果
```

## 验收场景

- `pptx-viewer` 技能存在，包含全部查看工具、幻灯片/形状锚点与只读说明，且不含 ZCode 产品名。
- `skills/pptx/SKILL.md` 引用的 `env_setup/setup.md` 实际存在且为纯离线说明。
- 渲染示例调用统一启动器，不再直接调用 `soffice` 或自行指定临时 profile。
- 来源记录中的版本与 `package.json` 一致，列出的本地文件字节数和 SHA-256 与工作树一致。
