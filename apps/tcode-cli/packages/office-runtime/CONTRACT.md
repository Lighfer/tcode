# office-runtime

内置文档插件（documents、pdf、presentations、spreadsheets）的查看面板共用这一份运行时。每个插件在自己的 package.json 里用 `office` 字段声明面板标题和格式，并把 `build` 脚本指向本包的 `scripts/build.mjs`；构建只保留该插件格式的解析器与查看器，输出到插件根目录的 `dist/`。面板、MCP 工具与锚点语法见 [src/CONTRACT.md](src/CONTRACT.md)。

不变量：

- 插件名取自插件的 `.tcode-plugin/plugin.json`，它同时是 MCP 服务名、面板 surface id 和 `ui://<name>/` 资源前缀；不能从目录名推导（目录名带 `-plugin` 后缀）。
- 构建必定产出 `contract.ts` 的 `OFFICE_RUNTIME_OUTPUTS`。官方插件定义、SEA 清单、桌面打包与远端资产都把它们列为必需资产，改动产物路径时这几处要一起改。
- 产物自包含：`dist/server.mjs` 与面板脚本由 esbuild 打包全部依赖，运行时不读取 `node_modules`；第三方许可随产物写入 `dist/THIRD_PARTY_NOTICES.txt`。
- 查看器只读：面板和工具从不写工作区文件。
- XLSX绘图命名空间兼容只转换ExcelJS解析的内存输入，复用原ZIP尺寸门禁；DocumentOwner、内容hash、fileHandle及Viewer分块始终使用原字节，不能以解析副本替换用户文件或丢弃图表/图片关系。
- 用户文件导入由当前文件输入持有单次取消权，沿同一signal等待导入、打开和资源读取。宿主visibility=false或卸载只中止未完成导入与当前可见报告，保留已打开文档、recent及其他后台页面；取消经原scope/callId到Agent权限终态，不直接删除权限投影。已分配partial依原十分钟idle sweep收尾，取消后不另发可能触发审批的清理工具请求，详见office-runtime.spec.md。

## 生产依赖检查

四包查看器dist自包含；生产技能的Python、docx/pptxgenjs、LibreOffice等依赖由管理员离线准备，不从QA或Codex缓存隐式取得。各包check-offline-env只探测当前PATH上的真实解释器和本地模块，不下载/安装/写全局PATH。Node模块优先按当前项目解析，随后保留插件目录与显式NODE_PATH的现有回退，不能将项目已有docx误报缺失。docx/setup.sh与xlsx/setup.sh仅定位插件根并转交同一检查器，缺Node返回127，检查缺项返回1，具备本格式能力返回0；不固定成功或失败。详细依赖与适用命令见docs/offline-plugins.md。

Word新建能力按正式routes/create.md的docx-js-core→node/bun generate.js判断，必须检测到docx npm库；仅有python-docx不能标记word新建就绪。Word内置Document修订编辑的实际imports为defusedxml.minidom/sax与标准库；postcheck/add_toc等以其实际imports为准，不把未用的lxml或其它格式库加为默认前置。PPTX按自身技能保留从零JS与模板/文字Python编辑的不同路径，不套用Word的判定。
