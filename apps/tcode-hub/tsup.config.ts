import { defineConfig } from "tsup";
import { readHubVersion } from "./scripts/image-package/hubVersion.mjs";

// 镜像内只放单文件 bundle，运行时不再需要 node_modules，因此依赖全部内联。
export default defineConfig({
  define: { __TCODE_HUB_VERSION__: JSON.stringify(await readHubVersion()) },
  entry: { hub: "src/main.ts" },
  outDir: "dist",
  format: "esm",
  platform: "node",
  target: "node24",
  outExtension: () => ({ js: ".mjs" }),
  splitting: false,
  sourcemap: true,
  clean: false,
  noExternal: [/.*/],
  // node:sqlite 只存在带前缀的形式，去掉前缀会导致运行时找不到模块。
  removeNodeProtocol: false,
  // 内联的 CommonJS 依赖（如 yauzl）会 require 内置模块，ESM 产物里需要显式提供 require。
  banner: {
    js: [
      "#!/usr/bin/env node",
      'import { createRequire as __hubCreateRequire } from "node:module";',
      "const require = __hubCreateRequire(import.meta.url);",
    ].join("\n"),
  },
});
