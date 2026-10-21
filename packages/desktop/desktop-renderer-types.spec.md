# 桌面 Renderer 类型边界

完整桌面检查包含 Main、Host、preload 和 Renderer。Window.tcode 与独立沙箱桥接类型直接从 preload 实际暴露的对象派生，避免平行接口和 any 掩盖错误。Renderer 以项目引用读取 preload 声明，CSS 与 Vite 环境使用实际构建器提供的类型。

此前根 typecheck 只包含 Host，完整桌面检查暴露已有全局声明缺失。本轮仅导出真实对象类型，桥接构建和安装顺序沿原路径；UI 仍通过 IPlatformService 访问平台能力。浏览器计时器按 window.setTimeout 类型声明，不混用 Node Timer。
