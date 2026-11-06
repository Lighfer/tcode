# Hub 插件运行时兼容选择

只有精确匹配当前配置的 Hub 插件目录 URL 时，HTTP 请求添加 `X-TCode-Plugin-Runtime`。JSON 包含实际 appVersion、Electron 宿主版本、platform、arch；未提供的版本不补默认值。桌面 Main 以真实 `process.versions.electron` 经既有 Main→Host→Agent 环境链写入 `TCODE_HOST_ELECTRON_VERSION`，独立 Node CLI 不伪装成 Electron。

该头只帮助内网 Hub 选择匹配的 Computer Use 分发版本，不授予权限。已有自定义 header 不能覆盖宿主事实；其他市场请求一律剥离这个内部头。Hub 目录继续拒绝重定向，重定向目的地不能收到该头。普通 CLI、远端或缺失/无效版本由 Hub 保持旧分发选择，不增加持久开关或遥测请求。

验证须包含真实回环 HTTP 请求：精确 Hub URL 携带宿主事实、自定义伪值被覆盖、非 Hub 不带、Hub 重定向被拒绝且目的地收到零请求。最终桌面包还需实捕获 Agent 发出的请求，证明环境链不是仅单测假设。
