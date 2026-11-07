# TCode

<div align="center">
  <img src="public/logo/tcode-app-icon.png" alt="TCode" width="128" height="128" />
</div>
<p align="center">
  简体中文 | <a href="README.en.md">English</a>
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-Apache--2.0-green" alt="License" /></a>
</p>
<p align="center">
  <img src="https://img.shields.io/badge/macOS-000000?logo=apple&logoColor=white" alt="macOS" />
  <img src="https://img.shields.io/badge/Windows-0078D6?logo=windows&logoColor=white" alt="Windows" />
  <img src="https://img.shields.io/badge/Linux-FCC624?logo=linux&logoColor=black" alt="Linux" />
</p>

<div align="center">
  <img src="public/screenshots/tcode-hero.png" alt="TCode" width="920" />
</div>

**TCode** 是开源 AI 编程工作台，提供桌面应用、浏览器界面和终端 Agent。自行配置模型供应商即可使用。

## 安装

TCode 面向内网使用，安装包由维护者离线打包后分发；装好之后，客户端会自动从内网更新服务器检查并升级。安装包未签名，按系统提示放行：

- **macOS**：拖进应用程序后若提示「已损坏」，执行 `xattr -dr com.apple.quarantine /Applications/TCode.app`
- **Windows**：SmartScreen 若提示无法识别，选「更多信息」→「仍要运行」
- **Linux**：AppImage 先 `chmod +x`；deb / rpm 用发行版包管理器安装

## 快速开始

- **使用者**：安装维护者分发的安装包，进入 设置 → 模型设置 添加模型供应商即可开始，详见 [使用手册](docs/user-guide.md)。
- **管理员**：在内网服务器部署 TCode Hub（Docker，支持 Linux ARM64 / AMD64），提供自动更新、插件市场、会话分享等服务，详见 [部署手册](docs/deployment.md)。
- **开发者**：

  ```bash
  pnpm install
  pnpm bootstrap
  pnpm dev:desktop
  ```

  环境要求、测试与打包见 [开发手册](docs/development.md)。

## 文档

| 文档                                      | 面向   | 内容                                                          |
| ----------------------------------------- | ------ | ------------------------------------------------------------- |
| [使用手册](docs/user-guide.md)            | 使用者 | 安装、模型与 MCP 配置、插件商店、会话分享、自动更新、常见问题 |
| [部署手册](docs/deployment.md)            | 管理员 | Hub 部署、发布安装包与更新、客户端验证、升级与备份            |
| [开发手册](docs/development.md)           | 开发者 | 环境、日常开发、测试与静态检查、桌面与 Hub 打包、同步上游     |
| [零外联验证](docs/egress-verification.md) | 开发者 | 验证应用不主动访问互联网的方法、判定标准与局限                |
| [TCode Hub](apps/tcode-hub/README.md)     | 管理员 | Hub 的构建、部署、运维与发布内容                              |
| [参与贡献](CONTRIBUTING.md)               | 开发者 | 改代码约定、离线发布流程、签名                                |

## 上游

相对 [ZCode](https://github.com/zai-org/ZCode) 公开源码，TCode 主要改了这些：

- 产品名、图标、命令和环境变量统一为 TCode
- 去掉智谱 / Z.ai 登录、OAuth、套餐和升级实现，改为自行配置供应商
- 官方插件市场改为仓库内置目录，不再拉取 Z.ai CDN
- 运行时不主动访问互联网：遥测与统计固定关闭，网页抓取与网络搜索默认关闭，自动更新只请求内网更新服务器
- 新增内网服务 [TCode Hub](apps/tcode-hub/README.md)，承担客户端配置、更新源、插件市场、会话分享等原本依赖云端的能力
- 移除 IM 机器人（Bots）；闲时任务、套餐与额度、官方 MCP 等云端能力已停用
- 桌面安装包离线打包，仓库不提供 CI 发布流水线
- 全新安装默认中文；没有可用模型时在设置里添加供应商（含 OpenAI 兼容接口），Hub 下发的受管模型同步后可直接选用
- Hub 可选管理页由 `HUB_ADMIN_TOKEN` 保护，支持维护场景、推荐模型、插件、配置、模型目录、分享与更新文件
- 内置插件创建器；设置里可开关并编辑自定义系统角色
- 批准菜单和计划模式的交互按本仓库的产品规则收口

## 免责声明

本项目仅供学习参考，不保证可用性与安全性，也不提供任何官方服务。

## 许可

Apache-2.0。源码来自上游 [ZCode](https://github.com/zai-org/ZCode)，版权归 Z.AI Co., Ltd。功能边界、执行风险、数据与第三方版权见 [NOTICE.md](NOTICE.md)。
