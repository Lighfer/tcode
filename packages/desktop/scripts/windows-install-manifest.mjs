import { readdir, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

export const WINDOWS_INSTALL_MANIFEST_NAME = ".tcode-install-manifest";
const MANIFEST_TEMP_PREFIX = `${WINDOWS_INSTALL_MANIFEST_NAME}.tmp-`;

/**
 * 写入 Windows 安装目录清单。清单供 NSIS 卸载器按文本逐行读取，因此只接受 ASCII 路径；
 * 重跑 afterPack 时跳过旧清单自身和残留临时文件，并通过同目录临时文件原子替换。
 */
export async function writeWindowsInstallManifest(root) {
  const files = [];
  const visit = async (directory, relativeDirectory = "") => {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const relativePath = relativeDirectory ? `${relativeDirectory}/${entry.name}` : entry.name;
      if (
        relativeDirectory === "" &&
        (entry.name === WINDOWS_INSTALL_MANIFEST_NAME ||
          entry.name.startsWith(MANIFEST_TEMP_PREFIX))
      ) {
        if (entry.name.startsWith(MANIFEST_TEMP_PREFIX)) {
          await rm(join(directory, entry.name), { force: true });
        }
        continue;
      }
      const absolutePath = join(directory, entry.name);
      if (entry.isDirectory()) {
        await visit(absolutePath, relativePath);
      } else if (entry.isFile() || entry.isSymbolicLink()) {
        files.push(relativePath.replaceAll("/", "\\"));
      }
    }
  };

  await visit(root);
  files.sort();
  const manifestContent = `${files.join("\r\n")}\r\n`;
  const nonAsciiPath = files.find((file) => !/^[\x20-\x7e]+$/.test(file));
  if (nonAsciiPath) {
    throw new Error(
      `Windows 安装清单只支持 ASCII 路径，无法写入：${JSON.stringify(nonAsciiPath)}；NSIS 文本读取会在非 ASCII 系统代码页下损坏该路径。`,
    );
  }

  const targetPath = join(root, WINDOWS_INSTALL_MANIFEST_NAME);
  const tempPath = join(root, `${MANIFEST_TEMP_PREFIX}${process.pid}-${Date.now()}`);
  try {
    await writeFile(tempPath, manifestContent, "utf8");
    await rename(tempPath, targetPath);
  } catch (error) {
    await rm(tempPath, { force: true }).catch(() => {});
    throw error;
  }
}
