---
name: env-setup
description: 检查 Windows x64 视频复刻插件的完整离线环境，不安装系统工具、不访问互联网。
---

# 视频复刻环境检查

本插件已经包含 Python、FFmpeg、FFprobe、Node、Python 包和网页模板依赖。会话开始时显示的完整命令是
唯一运行入口，前半段包含实际解释器、启动脚本、插件根目录和数据目录。不要猜测这些路径。

将命令末尾替换成 `env-check`，读取返回的 `ready`、平台和各组件版本。首次工具调用会在插件私有数据
目录中展开运行环境，两个 MCP 服务共用一份；无需预热、pip、npm install、registry 探测或管理员权限。

环境体检不会在线修复。缺包、文件校验失败、空间不足或不支持的平台应原样说明，由管理员重新提供完整
离线包。不能下载替代版本、修改系统 PATH、注册表或系统 Python。不要沿用上游联网环境准备命令。

网页初始化使用同一入口的 `init-webapp <标题> default` 或 `default-3d`；构建使用 `build <项目绝对路径>`。
Python、FFmpeg 和 Node 脚本也分别经 `python`、`ffmpeg`、`ffprobe`、`node` 子命令执行。
Windows PowerShell 调用带空格的解释器路径时使用调用运算符 `&`，保留每个路径的双引号。
