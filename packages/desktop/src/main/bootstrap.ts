import { app } from "electron";
import { mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { verifyDesktopNativeIpcAccess } from "./desktopNativeIpcPreflight.js";

/** 主实现的静态依赖可能在求值时启动原生子进程，检查成功前只能加载最小依赖。 */
async function bootstrapDesktopMain(
  loadMain: () => Promise<unknown> = () => import("./index.js"),
): Promise<void> {
  const nativeIpc = await verifyDesktopNativeIpcAccess();
  if (!nativeIpc.ok) {
    await reportNativeIpcStartupFailure(nativeIpc.code);
    app.exit(1);
    return;
  }
  await loadMain();
}

async function reportNativeIpcStartupFailure(code: string): Promise<void> {
  const message = `当前运行环境无法建立本机进程通信，请从桌面直接启动 TCode。系统错误代码：${code}`;
  // 常规 logger 会导入主程序的依赖链；失败分支使用最小异步日志，避免重新触发原生初始化。
  const directory = process.env.TCODE_LOG_DIR?.trim() || join(tmpdir(), "TCode");
  try {
    await mkdir(directory, { recursive: true });
    await writeFile(
      join(directory, "desktop-startup-error.log"),
      `[${new Date().toISOString()}] [pid:${process.pid}] ${message}\n`,
      "utf8",
    );
  } catch {
    // 日志目录不可写时仍以明确的启动失败退出，不能回退为加载主程序。
  }
  process.stderr.once("error", () => {});
  try {
    process.stderr.write(`${message}\n`);
  } catch {
    // 图形启动器可能没有可写 stderr；持久日志已尽力保存，错误输出不能阻止退出。
  }
}

// Electron 的 ESM 启动器等待顶层 await；主模块内的协议和路径设置因此仍早于 ready。
await bootstrapDesktopMain();
