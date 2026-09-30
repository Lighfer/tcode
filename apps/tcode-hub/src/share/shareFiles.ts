import { createHash } from "node:crypto";
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

/**
 * 分享附件的磁盘存放：`<分享目录>/<分享ID>/<附件ID 的 SHA-256>`。
 * 文件名由哈希得到，附件 ID 中的任何字符都不会进入路径。
 */
export class ShareFiles {
  constructor(readonly rootDir: string) {}

  static fileName(artifactId: string): string {
    return createHash("sha256").update(artifactId).digest("hex");
  }

  async write(shareId: string, artifactId: string, bytes: Uint8Array): Promise<void> {
    const directory = join(this.rootDir, shareId);
    await mkdir(directory, { recursive: true });
    const target = join(directory, ShareFiles.fileName(artifactId));
    const staged = `${target}.${process.pid}.tmp`;
    await writeFile(staged, bytes);
    await rename(staged, target);
  }

  async remove(shareId: string): Promise<void> {
    await rm(join(this.rootDir, shareId), { recursive: true, force: true });
  }
}
