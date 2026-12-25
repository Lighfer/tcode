# PDF 插件技能与离线 LibreOffice 边界

## 能力与所有者

- `skills/pdf/SKILL.md` 负责 PDF 报告、创意版式、学术排版与现有 PDF 处理；`skills/pdf-viewer/SKILL.md` 只说明 PDF 查看面板中的阅读、搜索、定位与截图。
- 查看工具与只读资源由 `office-runtime` 持有；`pdf-viewer` 使用的锚点为 `page:N[-M]`，不声称可编辑原 PDF。
- `skills/pdf/scripts/pdf.py` 中 `env.check` 与 `convert.office` 统一通过插件根目录的 `scripts/tcode_libreoffice.py` 调用本地 LibreOffice；`convert.office` 生成交付副本，输出路径等于输入路径时在启动前拒绝。

## 离线边界

- LibreOffice 仅从本机发现，每次调用使用隔离 profile 与有界超时；缺入口、启动失败或超时都返回明确错误，不下载或安装依赖。
- Creative 路线的 Playwright/Chromium、Academic 路线的 Tectonic 都是可选本地能力；Tectonic 只使用本地缓存资源（`--only-cached`），缺失时停止并报告未完成，不提供在线安装命令或公网下载示例。
- HTML/Creative 文档只引用本机或随包的字体、图标与数学资源，不使用 Google Fonts 或 CDN 链接；渲染脚本在导航前拦截非本地资源。

## 转换时序

```text
pdf.py convert.office input -o output.pdf
        │
        ├─ 输出路径 == 输入路径 ──▶ OutputOverwritesInput，未启动 LibreOffice
        │
        ▼
检查本地 LibreOffice（tcode_libreoffice.py）
        ├─ 未找到/无法启动 ──▶ DependencyMissing，说明离线准备方式，不生成输出
        │
        ▼
隔离 profile + 临时输出目录 ──▶ soffice --headless --convert-to pdf
        │
        ├─ 非零退出/超时 ──▶ ConvertError 或 Timeout，清理临时目录
        └─ 校验 %PDF- 魔数 ──▶ 原子替换到 output.pdf，输出 libreoffice_source
```

## 验收场景

- `pdf-viewer` 技能存在，包含全部查看工具、`page:N[-M]` 锚点与只读说明，且不含 ZCode 产品名。
- `convert.office` 经统一启动器执行；缺失 LibreOffice 或输出覆盖输入时明确失败。
- PDF 技能文档不包含在线安装命令、Tectonic 自动下载承诺或 Google Fonts/CDN 字体链接。
- 来源记录中的版本与 `package.json` 一致，列出的本地文件字节数和 SHA-256 与工作树一致。
