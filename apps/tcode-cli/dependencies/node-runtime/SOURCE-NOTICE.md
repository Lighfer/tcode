# MCP 随包 npm 输入

本目录的 `npm-11.9.0.tgz` 是正式产品离线运行输入，从 npm 官方 registry 固定版本获取，原归档字节不改写。版本、地址、字节数、SHA-256、registry SHA-512、许可证及 Node 引擎见 `manifest.json`。npm CLI 采用 Artistic-2.0，完整归档内保留各依赖许可证；构建时不剥离其依赖或文档。

npm 11.9.0 与项目固定 Node 24.14.0、Electron 44.7.0 内置 Node 24.21.0 均满足引擎要求。官方同步目标使用的 npm 12.2.0 需要 Node 24.15.0 起，故本项目在同一 MCP 回退能力上采用兼容版本，不改项目 Node 基线。

`packages/desktop/scripts/bundled-npm-assets.mjs` 先经 `source-assets.mjs` 验证固定输入，再完整 stage 到 Agent `node-runtime/npm`。该输入不放进 hoisted 开发依赖，不写开发者 npm/npx bin，不从 QA 工具目录复制，也不在运行时下载。普通开发 Node/pnpm 仍按项目工具链文档准备，不作为本目录固定输入。
