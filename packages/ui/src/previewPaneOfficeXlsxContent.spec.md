# Excel 文件预览

文件预览与工作流产物打开 `.xlsx`、`.xlsm`、`.xls` 时，由 `PreviewPaneOfficeContent` 交给 `PreviewPaneOfficeXlsxContent`，再用 `@extend-ai/react-xlsx` 的 `XlsxViewer` 只读渲染。

## 配色

- 表格区域固定用浅色渲染，不随应用的深色或浅色主题切换。`XlsxViewer` 的深色模式会把没有填充色的单元格画成近黑色，有显式填充的单元格仍保持文件里的原色；深色主题下表头保持蓝底、其余单元格变黑，与文件在 Excel 中的样子不符。
- 不向 `XlsxViewer` 传 `isDark`，依赖其默认值 `false`；`PreviewPaneOfficeContent` 因此不再接收应用主题。升级 `@extend-ai/react-xlsx` 时，必须确认 `isDark` 的默认值仍为 `false`。
- 工作表页签栏不属于表格内容，使用应用的主题色，仍随主题切换。

## 所有者

- 表格配色：`previewPaneOfficeXlsxContent.tsx` 唯一决定传给 `XlsxViewer` 的外观参数；调用方不传主题。
- 页签栏：`XlsxSheetTabs`，只读多表导航，不含编辑动作。

## 验收

1. 应用为深色主题，打开表头有填充色、正文无填充色的 `.xlsx`：正文单元格为白底，没有近黑色单元格；表头底色与文件一致。
2. 切换为浅色主题后，表格显示不变。
3. 多工作表文件在深色主题下，页签栏为应用的深色界面色，可用鼠标和键盘（左右方向键、Home、End）切换工作表。
