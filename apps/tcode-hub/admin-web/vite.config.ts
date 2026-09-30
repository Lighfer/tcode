import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const HERE = fileURLToPath(new URL(".", import.meta.url));
const HUB_DEV_TARGET = process.env.HUB_DEV_TARGET ?? "http://127.0.0.1:51234";

/**
 * 管理页由 Hub 在 /admin 下托管，构建产物只含同源资源（Hub 对该页面施加 `default-src 'self'` 的安全策略）。
 * 开发时经代理把 /admin/api 转发给本机运行的 Hub。
 */
export default defineConfig({
  root: HERE,
  base: "/admin/",
  plugins: [react()],
  build: {
    outDir: resolve(HERE, "../dist/admin"),
    emptyOutDir: true,
    sourcemap: false,
    modulePreload: { polyfill: false },
  },
  server: {
    port: 5174,
    proxy: { "/admin/api": HUB_DEV_TARGET },
  },
});
