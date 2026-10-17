import { cp, mkdir, mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";

/** WSL Docker 不可靠地解引用 Windows 目录链接；打包与冒烟必须消费同一份实际分发文件。 */
export async function withImageBuildContext({ outDir, dockerfile, distDir }, consume) {
  await mkdir(outDir, { recursive: true });
  const contextDir = await mkdtemp(join(outDir, ".image-context-"));
  try {
    await mkdir(join(contextDir, "dist"));
    await cp(dockerfile, join(contextDir, "Dockerfile"));
    for (const resource of ["hub.mjs", "web", "admin", "skills"]) {
      await cp(join(distDir, resource), join(contextDir, "dist", resource), {
        recursive: true,
        dereference: true,
      });
    }
    return await consume(contextDir);
  } finally {
    await rm(contextDir, { recursive: true, force: true });
  }
}
