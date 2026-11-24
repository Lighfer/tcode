import { defineConfig } from "tsup";

// 给外部插件作者使用的纯类型声明包：
// tsup 的 dts 内部使用 rollup-plugin-dts，将协议模块与 session-control 的声明内联进 dist，仅保留 zod 一个外部依赖。
// 被内联源码按各自包的路径别名解析：shared 的 `#src/*`、session-control 的 `#session-control/*` 均在此映射。
export default defineConfig({
  entry: {
    index: "src/contract.ts",
    manifest: "src/manifest.ts",
    sessions: "src/sessions.ts",
    "protocol-v4": "src/protocol-v4.ts",
  },
  format: ["esm"],
  outDir: "dist",
  clean: true,
  dts: {
    only: true,
    resolve: [/^@tcode\//, /^#/],
    compilerOptions: {
      // tsup 内部会设 baseUrl，TypeScript 6 对它报弃用。
      ignoreDeprecations: "6.0",
      composite: false,
      declarationMap: false,
      // 被内联的源码在 packages/ 下各处，rootDir 放到仓库根。
      rootDir: "../..",
      // 被内联的 v4 协议源码里有用到 DOM 与 Node 全局类型的运行时代码；产物只保留导出用到的声明。
      lib: ["es2024", "dom"],
      types: ["node"],
      paths: {
        "@tcode/shared/extension-host": ["../shared/src/extension-host/index.ts"],
        "@tcode/shared/tcode-protocol-v4": ["../shared/src/tcode-protocol-v4/index.ts"],
        "@tcode/session-control/contracts": ["../session-control/src/contract.ts"],
        "#src/*": ["../shared/src/*"],
        "#session-control/*": ["../session-control/src/*"],
      },
    },
  },
});
