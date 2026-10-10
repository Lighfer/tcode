# TCode

<div align="center">
  <img src="public/logo/tcode-app-icon.png" alt="TCode" width="128" height="128" />
</div>
<p align="center">
  <a href="README.md">简体中文</a> | English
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

**TCode** is an open-source AI coding workspace with a desktop app, a browser UI, and a terminal Agent. Configure your own model providers.

## Install

TCode is meant for intranet use: maintainers package installers offline and hand them out, and once installed the client checks the intranet update server and upgrades itself. Installers are unsigned; open them with the system prompt:

- **macOS**: If it says the app is damaged, run `xattr -dr com.apple.quarantine /Applications/TCode.app`
- **Windows**: If SmartScreen does not recognize it, choose More info → Run anyway
- **Linux**: `chmod +x` the AppImage, or install the deb / rpm

## Quick start

- **Users**: install the package your maintainer hands out, then open Settings → Model Settings and add a model provider. See the [user guide](docs/user-guide.md).
- **Administrators**: deploy TCode Hub on an intranet server (Docker, Linux ARM64 / AMD64). It provides auto-update, the plugin marketplace, conversation sharing, and more. See the [deployment guide](docs/deployment.md).
- **Developers**:

  ```bash
  pnpm install
  pnpm bootstrap
  pnpm dev:desktop
  ```

  See the [development guide](docs/development.md) for requirements, tests, and packaging.

## Documentation

The detailed manuals are written in Chinese.

| Document                                                | Audience       | Content                                                                                    |
| ------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------ |
| [User guide](docs/user-guide.md)                        | Users          | Install, models and MCP, plugin store, conversation sharing, auto-update, troubleshooting  |
| [Deployment guide](docs/deployment.md)                  | Administrators | Deploy Hub, publish installers and updates, verify clients, upgrade and back up            |
| [Development guide](docs/development.md)                | Developers     | Environment, daily development, tests and checks, desktop and Hub packaging, upstream sync |
| [Zero-egress verification](docs/egress-verification.md) | Developers     | How to verify the app never contacts the internet on its own, pass criteria, limits        |
| [TCode Hub](apps/tcode-hub/README.md)                   | Administrators | Build, deploy, operate, and publish content for Hub                                        |
| [Contributing](CONTRIBUTING.md)                         | Developers     | Coding conventions, offline release flow, signing                                          |

## Upstream

Compared with the public [ZCode](https://github.com/zai-org/ZCode) source, TCode mainly changes the following:

- Product name, icons, commands, and environment variables are unified as TCode
- Zhipu / Z.ai login, OAuth, plan, and upgrade implementations are removed; you configure providers yourself
- The official plugin catalog is bundled in-repo and no longer fetched from the Z.ai CDN
- The app does not contact the internet on its own: telemetry and statistics are permanently off, web fetch and web search are off by default, and auto-update only talks to the intranet update server
- A new intranet service, [TCode Hub](apps/tcode-hub/README.md), provides client configuration, the update feed, the plugin marketplace, and conversation sharing that used to depend on the cloud
- IM bots (Bots) are removed; cloud features such as off-peak tasks, plans and quotas, and official MCP servers are disabled
- Desktop installers are packaged offline; the repository ships no CI release pipeline
- Fresh installs default to Chinese; onboarding supports custom OpenAI-compatible endpoints and automatic setup from Hub provider presets
- An optional Hub admin page, protected by `HUB_ADMIN_TOKEN`, manages scenes, provider presets, plugins, configuration, the model catalog, shares, and update files
- Plugin Creator is bundled; Settings can enable and edit a custom system role
- Approval and Plan follow this repo's product rules

## Disclaimer

This project is for learning and reference only. It does not guarantee availability or safety, and it is not an official service.

## License

Apache-2.0. The source comes from upstream [ZCode](https://github.com/zai-org/ZCode). Copyright belongs to Z.AI Co., Ltd. See [NOTICE.md](NOTICE.md) for feature boundaries, execution risk, data handling, and third-party copyright.
