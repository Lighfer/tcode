# Desktop向Agent传递宿主Electron版本

Computer Use的市场包选择需要真实宿主ABI。Electron Main从自己的process.versions.electron产生TCODE_HOST_ELECTRON_VERSION，通过已有Main→Host→独立Node Agent受控环境传递。该字段只描述宿主，不是独立Agent Node的版本；不写死版本、不存设置副本，用户.env/source.headers/命令环境不能覆盖。没有真实Electron版本时删除继承伪值，独立CLI与远端不自称新版宿主。

Agent只向内网Hub市场请求发送X-TCode-Plugin-Runtime，包含appVersion、electronVersion、platform、arch；非Hub市场不发送。Host→Agent和远端剔除由共享启动边界统一处理。最终Windows包须抓实际Agent请求证明Electron44.7.0来自Main；合成header测试只支持选择器合同，不代表最终宿主验证。

## 项目记忆与 CLI 配置

Main 将实际选择的 `TCODE_DATA_BASE_DIR` 传给 Host。Agent 的项目记忆与 Host 使用同一数据根。Main 不覆盖用户的 `TCODE_STORAGE_DIR`，避免数据库路径没有改变而插件和会话文件切换到新位置。独立 CLI 未收到数据根时按自身的存储配置读取项目记忆。
