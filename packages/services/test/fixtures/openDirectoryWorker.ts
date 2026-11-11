import { access, writeFile } from "node:fs/promises";
import { createProjectStack, openDirectory } from "./projectStack.js";

/**
 * 在独立进程里以“另一个窗口的 Host”身份打开目录，输出得到的项目 ID。
 * 用法：node --import tsx openDirectoryWorker.ts <数据根目录> <要打开的目录> <就绪文件> <起跑文件>
 * 就绪文件由本进程创建，起跑文件由测试进程创建，用来让多个进程尽量同时发起请求。
 */
const [root, directory, readyFile, startFile] = process.argv.slice(2);
if (!root || !directory || !readyFile || !startFile) {
  throw new Error("用法：<数据根目录> <要打开的目录> <就绪文件> <起跑文件>");
}

const stack = createProjectStack(root);
try {
  // 先完成数据库初始化与迁移，起跑后只剩目录打开请求在竞争。
  await stack.service.readProjects();
  await writeFile(readyFile, "ready");

  for (;;) {
    try {
      await access(startFile);
      break;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  }

  const project = await openDirectory(stack, directory);
  process.stdout.write(JSON.stringify({ id: project.id }));
} finally {
  stack.close();
}
