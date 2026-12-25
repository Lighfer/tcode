import assert from "node:assert/strict";
import { mkdtemp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  WINDOWS_INSTALL_MANIFEST_NAME,
  writeWindowsInstallManifest,
} from "./windows-install-manifest.mjs";

async function withTempDirectory(run) {
  const directory = await mkdtemp(join(tmpdir(), "tcode-install-manifest-"));
  try {
    await run(directory);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

test("Windows 安装清单跳过自身与残留临时文件，并可在重跑后保持一致", async () => {
  await withTempDirectory(async (root) => {
    await mkdir(join(root, "resources"), { recursive: true });
    await writeFile(join(root, "TCode.exe"), "exe");
    await writeFile(join(root, "resources", "app.asar"), "asar");
    await writeFile(join(root, WINDOWS_INSTALL_MANIFEST_NAME), "旧清单\r\n");
    await writeFile(join(root, `${WINDOWS_INSTALL_MANIFEST_NAME}.tmp-stale`), "残留");

    await writeWindowsInstallManifest(root);
    const first = await readFile(join(root, WINDOWS_INSTALL_MANIFEST_NAME), "utf8");
    assert.equal(first, "TCode.exe\r\nresources\\app.asar\r\n");

    await writeWindowsInstallManifest(root);
    const second = await readFile(join(root, WINDOWS_INSTALL_MANIFEST_NAME), "utf8");
    assert.equal(second, first);
    assert.deepEqual(
      (await readdir(root)).filter((name) =>
        name.startsWith(`${WINDOWS_INSTALL_MANIFEST_NAME}.tmp-`),
      ),
      [],
      "本次写入和残留临时文件都应被清理，不再留下",
    );
  });
});

test("Windows 安装清单拒绝非 ASCII 路径，避免 NSIS 文本读取损坏路径", async () => {
  await withTempDirectory(async (root) => {
    await writeFile(join(root, "说明.txt"), "text");

    await assert.rejects(() => writeWindowsInstallManifest(root), /只支持 ASCII 路径/);
  });
});
