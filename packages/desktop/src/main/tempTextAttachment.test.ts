import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import {
  mkdir,
  mkdtemp,
  readFile,
  rename,
  rm,
  rmdir,
  stat,
  symlink,
  unlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after, before } from "node:test";

type TempTextAttachmentModule = typeof import("./tempTextAttachment.js");

let tempRoot = "";
let attachmentModule: TempTextAttachmentModule;
let previousDataBaseDir: string | undefined;

before(async () => {
  tempRoot = await mkdtemp(join(tmpdir(), "tcode-temp-text-attachment-"));
  previousDataBaseDir = process.env.TCODE_DATA_BASE_DIR;
  process.env.TCODE_DATA_BASE_DIR = join(tempRoot, "data");
  attachmentModule = await import("./tempTextAttachment.js");
});

after(async () => {
  if (previousDataBaseDir === undefined) delete process.env.TCODE_DATA_BASE_DIR;
  else process.env.TCODE_DATA_BASE_DIR = previousDataBaseDir;
  await rm(tempRoot, { recursive: true, force: true });
});

test("首次并发粘贴复用普通目录，文件各自独占且内容互不覆盖", async () => {
  const texts = ["材料甲", "材料乙", "材料丙"];
  const created = await Promise.all(
    texts.map((text) => attachmentModule.createTempTextAttachment({ text, filename: "note.txt" })),
  );
  assert.equal(new Set(created.map((file) => file.localPath)).size, texts.length);
  for (const [index, { localPath }] of created.entries()) {
    assert.equal(await readFile(localPath, "utf8"), texts[index]);
    if (process.platform !== "win32") assert.equal((await stat(localPath)).mode & 0o077, 0);
    assert.equal(await attachmentModule.removeTempTextAttachment({ localPath }), true);
  }
});

test("临时文本附件创建后可删除，重复删除返回 false", async () => {
  const created = await attachmentModule.createTempTextAttachment({
    text: "hello temp attachment",
    filename: "note.txt",
  });
  assert.equal(existsSync(created.localPath), true);
  assert.equal(await readFile(created.localPath, "utf8"), "hello temp attachment");
  assert.equal(
    await attachmentModule.removeTempTextAttachment({ localPath: created.localPath }),
    true,
  );
  assert.equal(existsSync(created.localPath), false);
  assert.equal(
    await attachmentModule.removeTempTextAttachment({ localPath: created.localPath }),
    false,
  );
});

test("临时文本附件删除拒绝数据根外文件与目录链接", async (t) => {
  const outsidePath = join(tempRoot, "outside.txt");
  await writeFile(outsidePath, "keep outside", "utf8");
  assert.equal(await attachmentModule.removeTempTextAttachment({ localPath: outsidePath }), false);
  assert.equal(await readFile(outsidePath, "utf8"), "keep outside");
  assert.equal(
    await attachmentModule.removeTempTextAttachment({ localPath: "../outside.txt" }),
    false,
  );

  const linkDir = join(process.env.TCODE_DATA_BASE_DIR!, ".tcode", "tmp", "paste-attachments");
  await mkdir(linkDir, { recursive: true });
  const outsideDir = join(tempRoot, "outside-dir");
  await mkdir(outsideDir, { recursive: true });
  const victimPath = join(outsideDir, "victim.txt");
  await writeFile(victimPath, "keep victim", "utf8");
  const junctionPath = join(linkDir, "linked-dir");
  try {
    await symlink(outsideDir, junctionPath, process.platform === "win32" ? "junction" : "dir");
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "EPERM" || code === "EACCES" || code === "EINVAL") {
      t.skip(`当前环境无法创建目录链接（${code}）`);
      return;
    }
    throw error;
  }
  assert.equal(await attachmentModule.removeTempTextAttachment({ localPath: victimPath }), false);
  assert.equal(await readFile(victimPath, "utf8"), "keep victim");
  // 经由联接目录访问的同一文件也必须因规范路径落在临时根外而拒绝删除。
  assert.equal(
    await attachmentModule.removeTempTextAttachment({
      localPath: join(junctionPath, "victim.txt"),
    }),
    false,
  );
  assert.equal(await readFile(victimPath, "utf8"), "keep victim");
});

test("临时文本附件删除拒绝文件符号链接", async (t) => {
  const outsidePath = join(tempRoot, "outside-file-link.txt");
  await writeFile(outsidePath, "keep outside", "utf8");
  const linkDir = join(process.env.TCODE_DATA_BASE_DIR!, ".tcode", "tmp", "paste-attachments");
  await mkdir(linkDir, { recursive: true });
  const linkPath = join(linkDir, "linked.txt");
  try {
    await symlink(outsidePath, linkPath, "file");
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "EPERM" || code === "EACCES" || code === "EINVAL") {
      t.skip(`当前环境无法创建文件链接（${code}）`);
      return;
    }
    throw error;
  }
  assert.equal(await attachmentModule.removeTempTextAttachment({ localPath: linkPath }), false);
  assert.equal(await readFile(outsidePath, "utf8"), "keep outside");
});

async function removeDirectoryLink(path: string): Promise<void> {
  await unlink(path).catch(() => rmdir(path));
}

test("临时文本附件创建与删除拒绝 tmp 或 paste-attachments 祖先目录为链接", async (t) => {
  const dataBaseDir = process.env.TCODE_DATA_BASE_DIR!;
  const dataRoot = join(dataBaseDir, ".tcode");
  const tmpDir = join(dataRoot, "tmp");
  const pasteDir = join(tmpDir, "paste-attachments");
  await attachmentModule.createTempTextAttachment({ text: "seed", filename: "seed.txt" });

  const outsidePaste = join(tempRoot, "outside-paste-ancestor");
  await mkdir(outsidePaste, { recursive: true });
  const pasteVictim = join(outsidePaste, "victim.txt");
  await writeFile(pasteVictim, "keep paste victim", "utf8");
  const pasteBackup = join(tempRoot, "paste-attachments-backup");
  await rename(pasteDir, pasteBackup);
  try {
    try {
      await symlink(outsidePaste, pasteDir, process.platform === "win32" ? "junction" : "dir");
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === "EPERM" || code === "EACCES" || code === "EINVAL") {
        t.skip(`当前环境无法创建目录链接（${code}）`);
        return;
      }
      throw error;
    }
    await assert.rejects(
      attachmentModule.createTempTextAttachment({
        text: "must not write",
        filename: "blocked.txt",
      }),
      /临时文本附件目录/u,
    );
    assert.equal(
      await attachmentModule.removeTempTextAttachment({ localPath: pasteVictim }),
      false,
    );
    assert.equal(await readFile(pasteVictim, "utf8"), "keep paste victim");
  } finally {
    await removeDirectoryLink(pasteDir).catch(() => {});
    await rename(pasteBackup, pasteDir).catch(() => {});
  }

  const outsideTmp = join(tempRoot, "outside-tmp-ancestor");
  await mkdir(join(outsideTmp, "paste-attachments"), { recursive: true });
  const tmpVictim = join(outsideTmp, "paste-attachments", "victim.txt");
  await writeFile(tmpVictim, "keep tmp victim", "utf8");
  const tmpBackup = join(tempRoot, "tmp-backup");
  await rename(tmpDir, tmpBackup);
  try {
    try {
      await symlink(outsideTmp, tmpDir, process.platform === "win32" ? "junction" : "dir");
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === "EPERM" || code === "EACCES" || code === "EINVAL") {
        t.skip(`当前环境无法创建目录链接（${code}）`);
        return;
      }
      throw error;
    }
    await assert.rejects(
      attachmentModule.createTempTextAttachment({
        text: "must not write",
        filename: "blocked.txt",
      }),
      /临时文本附件目录/u,
    );
    assert.equal(await attachmentModule.removeTempTextAttachment({ localPath: tmpVictim }), false);
    assert.equal(await readFile(tmpVictim, "utf8"), "keep tmp victim");
  } finally {
    await removeDirectoryLink(tmpDir).catch(() => {});
    await rename(tmpBackup, tmpDir).catch(() => {});
  }
});
