# 项目配置作用域

用户配置继续使用完整运行参数schema。项目配置仅声明MCP、Hook、skill/command可用性，以及插件enabledPlugins/options和按绝对路径的技能开关。项目不能改代理、CA、存储、权限模式、功能开关、日志、UI、并发、插件目录或市场；在校验前按项目schema剔除这些参数，非法的禁用字段也不能拖垮合法扩展声明。

loadProjectConfigFile必须显式选择project解析，其他loadFileConfig旧调用默认user，保留兼容。MCP文件中的isolation=session/workspace与现有连接池同源，不丢掉整条声明；项目MCP与Hook的信任门继续独立生效，schema通过不等于可以执行。

验收覆盖真实项目文件装载、合法扩展保留、越权字段剔除、非法越权字段不干扰、用户参数不变、技能绝对路径开关和两种MCP isolation。
