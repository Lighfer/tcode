# 插件面板声明只读查询

plugins/listUiSurfaces 默认只返回已启用插件的真实 ui.surfaces 声明，旧请求行为不变。管理页可显式 includeDisabled=true 查询同一已解析 PluginMetadata 中的禁用插件声明，供启用操作展示；声明不存在时不虚构入口。

此查询不创建会话，不连接 MCP，不启动 Helper，不发资源请求；它不授予插件运行权限。service 仅透传可选查询字段，默认不添加该字段。真正打开面板继续执行现有启用/信任/owner 检查。
