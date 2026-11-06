import { stat } from "node:fs/promises";
import { join } from "node:path";
import type { IRemoteBackend } from "@tcode/server/remote/backend.js";
import { REMOTE_BASE, waitForClose } from "@tcode/server/remote/deployShared.js";
import { quotePosixPathArg, quotePosixShellArg } from "@tcode/server/remote/posixShell.js";

/** 兼容旧归档只限源目录自身ENOENT；目录存在后，缺件与权限错误必须原样失败。 */
export async function validateOptionalLocalDirectory(
  source: string,
  requiredFiles: readonly string[],
): Promise<boolean> {
  let directory;
  try {
    directory = await stat(source);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
  if (!directory.isDirectory())
    throw Object.assign(new Error(`资源源路径不是目录：${source}`), { code: "ENOTDIR" });
  for (const file of requiredFiles) {
    const path = join(source, file);
    if (!(await stat(path)).isFile())
      throw Object.assign(new Error(`资源必需入口不是文件：${path}`), { code: "EINVAL" });
  }
  return true;
}

// 使用已经部署的同一Node读取errno；POSIX test不能区分权限不足与源目录不存在。
const DIRECTORY_PROBE = `const fs=require('node:fs/promises'),path=require('node:path');
(async()=>{
const installed=process.argv[3]==='installed-copy',incomplete=()=>process.stdout.write('tcode-source-directory:incomplete');
let directory;
try{directory=await fs.stat(process.argv[1]);}catch(error){if(error.code==='ENOENT'){process.stdout.write('tcode-source-directory:missing');return;}throw error;}
if(!directory.isDirectory()){if(installed){incomplete();return;}throw Object.assign(new Error('资源源路径不是目录'),{code:'ENOTDIR'});}
for(const file of JSON.parse(process.argv[2])){let entry;try{entry=await fs.stat(path.join(process.argv[1],file));}catch(error){if(installed&&(error.code==='ENOENT'||error.code==='ENOTDIR')){incomplete();return;}throw error;}if(!entry.isFile()){if(installed){incomplete();return;}throw Object.assign(new Error('资源必需入口不是文件：'+file),{code:'EINVAL'});}}
process.stdout.write('tcode-source-directory:present');
})().catch(error=>{process.stderr.write(String(error.code||'ERR')+': '+error.message);process.exitCode=1;});`;

/** Node已安装后检查目录；源缺件报错，安装副本缺件返回false以修复，读取错误始终上抛。 */
export async function validateOptionalRemoteDirectory(
  backend: IRemoteBackend,
  source: string,
  requiredFiles: readonly string[],
  signal?: AbortSignal,
  mode: "optional-source" | "installed-copy" = "optional-source",
): Promise<boolean> {
  signal?.throwIfAborted();
  const stream = await backend.exec(
    `${quotePosixPathArg(`${REMOTE_BASE}/node`)} -e ${quotePosixShellArg(DIRECTORY_PROBE)} ${quotePosixPathArg(source)} ${quotePosixShellArg(JSON.stringify(requiredFiles))} ${quotePosixShellArg(mode)}`,
  );
  let output = "";
  stream.stdout.on("data", (chunk: Buffer | string) => {
    output += chunk.toString();
  });
  await waitForClose(stream);
  signal?.throwIfAborted();
  if (output === "tcode-source-directory:missing") return false;
  if (mode === "installed-copy" && output === "tcode-source-directory:incomplete") return false;
  if (output === "tcode-source-directory:present") return true;
  throw new Error("远端资源目录检查未返回有效结果");
}
