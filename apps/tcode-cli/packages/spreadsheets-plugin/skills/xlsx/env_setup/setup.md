# TCode 离线依赖准备

本目录只检查本地环境，不自动下载、安装或修改系统 PATH。
从管理员提供的离线包准备 Python/Node 依赖、LibreOffice 和字体，再为当前进程设置 PATH/NODE_PATH。
浏览器使用已有 Chromium/Chrome/Edge；TeX 需要完整本地 Tectonic 资源缓存。
在插件根目录运行 node scripts/check-offline-env.mjs 查看实际能力与缺项。
缺少依赖时停止对应任务并说明未执行的验证，不能声称文档已完成渲染或表格已重算。
