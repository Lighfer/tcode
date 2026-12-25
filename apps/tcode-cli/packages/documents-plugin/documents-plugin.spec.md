# Documents 插件技能与离线边界

## 能力与所有者

- `skills/docx/SKILL.md` 负责 DOCX 的创建、编辑、审阅、转换与内容抽取；`skills/docx-viewer/SKILL.md` 只说明如何在查看面板中打开、阅读、定位和讨论文档。
- 查看面板、会话状态、解析缓存与文件只读约束由 `office-runtime` 持有，本插件不维护第二份查看状态，也不通过查看器修改工作区文件。
- 查看技能只描述实际提供的工具与锚点：`open_document`、`read_document`、`search_document`、`show_in_viewer`、`get_view`、`capture_view`，以及 `p:N[-M]`、`t:N[/rRcC]`。

## 离线边界

- 随包技能统一使用 TCode 产品名，不保留 ZCode Desktop 或其它上游产品名。
- 生产依赖只检查本机状态；缺少 Python、Node、LibreOffice、Poppler 或字体时由管理员从离线介质准备，不自动下载、安装或修改系统 `PATH`。
- 字体优先使用本机或随包字体，不在技能示例中引导下载或安装字体。

## 查看与引用时序

```text
用户要求查看/讨论文档
        │
        ▼
open_document(path, at?) ──▶ office-runtime DocumentOwner 记录当前文档
        │                              │
        ▼                              ▼
read_document / search_document   面板通过 load_document 读取只读字节
        │
        ▼
show_in_viewer(targets, quote, note) ──▶ 面板定位并高亮
        │
        ├─ 用户选择/添加引用 ──▶ get_view 返回当前位置与选区
        └─ 需要核对版式 ──────▶ capture_view 截取渲染画面
```

## 验收场景

- `docx-viewer` 技能存在，包含全部查看工具、DOCX 锚点语法与只读说明，且不含 ZCode 产品名。
- 查看技能与制作技能职责分离，制作技能仍负责 DOCX 生成与修改。
- 来源记录中的版本与 `package.json` 一致，列出的本地文件字节数和 SHA-256 与工作树一致。
