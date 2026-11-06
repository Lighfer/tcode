---
name: document-skills
description: 创建、编辑、读取和检查 Word、PDF、PowerPoint 或电子表格；按文件类型选择对应的办公插件技能。
---

# 文档技能

先确认输出类型，再加载对应的已启用插件技能：Word 使用 `documents:docx`，PDF 使用 `pdf:pdf`，PowerPoint 使用 `presentations:pptx`，电子表格使用 `spreadsheets:xlsx`。四个插件各自提供创建、编辑、检查与查看能力。对应插件未启用时说明需要启用的具体插件，不使用其他格式的技能冒充。

操作前运行本插件 `scripts/check-offline-env.mjs` 检查本地依赖；不能自动安装或下载依赖、字体、浏览器，缺失时给出实际缺项和离线准备方式。源文件默认保留，产物写入用户指定位置。
