# Spreadsheets 插件技能与离线重算边界

## 能力与所有者

- `skills/xlsx/SKILL.md` 负责电子表格创建、编辑、分析、图表与转换；`skills/xlsx-viewer/SKILL.md` 只说明查看面板中的工作表、单元格与公式讨论。
- 查看工具与只读状态由 `office-runtime` 持有；`xlsx-viewer` 使用 `Sheet[!A1[:B2]]` 锚点，并区分文件内缓存值与面板计算值。
- `skills/xlsx/xlsx.py` 的 `recalc` 与内部自动重算调用统一入口 `scripts/tcode_libreoffice.py`，由启动器负责发现本机 LibreOffice、复制隔离 profile、准备重算宏和校验成功收据。

## 离线边界

- LibreOffice 只在本地存在时使用；缺少入口或执行失败时返回包含缺项的明确错误，不自动下载、安装或修改系统 `PATH`。
- 重算只接受成功收据后才扫描公式错误；未验证时不得输出“已重算”或“已通过完整性门禁”。
- 字体优先使用本机或随包字体，不在技能示例中引导下载或安装字体。

## 重算时序

```text
xlsx.py recalc <xlsx>
        │
        ▼
tcode_libreoffice.run_libreoffice(recalculate=<xlsx>)
        ├─ 未找到本地入口/启动失败/超时 ──▶ 返回 error，不报告重算成功
        │
        ▼
复制隔离 profile ──▶ 写入输入/收据 URI 到 TCode.xba ──▶ 启动 soffice 执行重算宏
        │
        ├─ 缺收据/收据非 ok/非零退出 ──▶ 返回 error
        └─ 收据 ok ──▶ openpyxl 扫描缓存值与公式错误 ──▶ 输出结构 JSON 与 libreoffice_source
```

## 验收场景

- `xlsx-viewer` 技能存在，包含全部查看工具、单元格锚点、公式计算值说明，且不含 ZCode 产品名。
- `xlsx.py` 经统一启动器执行重算；伪造本地 soffice 时请求带隔离 profile 与重算宏，缺失入口时明确失败且不修改输入。
- 技能文档中的 `recalc` 与转换示例指向统一启动器，不提供在线安装命令。
- 来源记录中的版本与 `package.json` 一致，列出的本地文件字节数和 SHA-256 与工作树一致。
