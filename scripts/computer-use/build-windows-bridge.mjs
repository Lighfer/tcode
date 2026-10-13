import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const run = promisify(execFile);

/** 仅在构建时使用系统编译器，分发产物运行时使用 Windows 自带的 .NET Framework。 */
export async function buildWindowsAutomationBridge(output) {
  if (process.platform !== "win32" || process.arch !== "x64")
    throw new Error("Windows UI Automation 桥接程序必须在 Windows x64 构建");
  const framework = join(
    process.env.WINDIR ?? "C:/Windows",
    "Microsoft.NET/Framework64/v4.0.30319",
  );
  const compiler = join(framework, "csc.exe");
  const source = fileURLToPath(new URL("./native/WindowsAutomationBridge.cs", import.meta.url));
  const references = [
    "WPF/UIAutomationClient.dll",
    "WPF/UIAutomationTypes.dll",
    "WPF/WindowsBase.dll",
    "System.Web.Extensions.dll",
    "System.Windows.Forms.dll",
  ];
  await run(
    compiler,
    [
      "/nologo",
      "/target:exe",
      "/platform:x64",
      `/out:${output}`,
      ...references.map((path) => `/reference:${join(framework, path)}`),
      source,
    ],
    { windowsHide: true },
  );
  const { stdout } = await run(compiler, ["/help"], { windowsHide: true });
  const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
  return {
    compiler: "Windows .NET Framework csc.exe",
    compilerVersion: stdout.split(/\r?\n/).filter(Boolean)[0],
    compilerSha256: hash(await readFile(compiler)),
    source: "scripts/computer-use/native/WindowsAutomationBridge.cs",
    sourceSha256: hash(await readFile(source)),
    outputSha256: hash(await readFile(output)),
    systemDependencies: [
      "Windows .NET Framework 4.x",
      "Windows UI Automation",
      "user32.dll",
      "kernel32.dll",
      "gdi32.dll",
    ],
  };
}
