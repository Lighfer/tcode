# 插件类型包 `@tcode/plugin-api`

- 四个入口（根、`/manifest`、`/sessions`、`/protocol-v4`）只有 `export type { … } from`，来源只有 `@tcode/shared/extension-host` 与 `@tcode/shared/tcode-protocol-v4`。不手写类型，不导出运行时的值；要新增类型先加在协议模块里。
- `package.json` 的 version 等于 `EXTENSION_API_VERSION`（工程测试 `test/version.test.ts`）。能力表变化时两处一起升版。
- 仓库内的消费方读 `src`（tsconfig `paths` + 项目引用）；仓库外读 `pnpm --filter @tcode/plugin-api build` 产出的 `dist`：协议声明全部内联，只依赖 `zod`。
