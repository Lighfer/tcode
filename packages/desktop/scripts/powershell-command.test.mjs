import assert from "node:assert/strict";
import childProcess from "node:child_process";
import { execFileSync } from "node:child_process";
import { copyFile, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  createEncodedPowerShellArgs,
  createWindowsPowerShellSecurityArgs,
  escapePowerShellLiteral,
  verifyWindowsAuthenticodeSignature,
} from "./powershell-command.mjs";

function decodeCommand(args) {
  assert.deepEqual(args.slice(0, 4), [
    "-NoLogo",
    "-NoProfile",
    "-NonInteractive",
    "-EncodedCommand",
  ]);
  assert.equal(args.length, 5);
  return Buffer.from(args[4], "base64").toString("utf16le");
}

test("PowerShell 路径字面量安全转义单引号与排版引号", () => {
  for (const [value, expected] of [
    ["a'b", "'a''b'"],
    ["a\u2018b", "'a\u2018\u2018b'"],
    ["a\u2019b", "'a\u2019\u2019b'"],
    ["a\u201Ab", "'a\u201A\u201Ab'"],
    ["a\u201Bb", "'a\u201B\u201Bb'"],
  ]) {
    assert.equal(escapePowerShellLiteral(value), expected);
  }
  for (const value of ["a\u0000b", "a\nb", "a\rb"]) {
    assert.throws(() => escapePowerShellLiteral(value), /NUL or newline/);
  }
});

test("动态参数使用 base64 绑定变量，避免空格和元字符注入", () => {
  const values = ["C:\\Program Files\\T'Code;测试\\helper.exe", "value with spaces & symbols"];
  const args = createEncodedPowerShellArgs(
    "[Console]::Out.Write($tcodeArg0 + '|' + $tcodeArg1)",
    values,
  );
  const command = decodeCommand(args);
  assert.doesNotMatch(command, /\$args/);
  for (const [index, value] of values.entries()) {
    assert.equal(command.includes(value), false);
    assert.ok(command.includes(`$tcodeArg${index}=`));
    assert.ok(command.includes(Buffer.from(value, "utf8").toString("base64")));
  }
});

test("从 PSHOME 显式加载 Windows PowerShell Security 模块", () => {
  const command = decodeCommand(
    createWindowsPowerShellSecurityArgs("[Console]::Out.Write('loaded')"),
  );
  assert.ok(
    command.includes("[IO.Path]::Combine($PSHOME,'Modules','Microsoft.PowerShell.Security'"),
  );
  assert.ok(command.includes("Import-Module -Name $tcodeSecurityModule -Force -ErrorAction Stop"));
  assert.ok(command.includes("Windows PowerShell Security module load failed"));
  assert.ok(command.includes("exit 26"));
  assert.equal(command.includes("$env:PSModulePath"), false);
  assert.ok(command.includes("$ProgressPreference='SilentlyContinue';"));
  assert.ok(
    command.indexOf("$ProgressPreference='SilentlyContinue'") < command.indexOf("Import-Module"),
  );
});

test(
  "Windows PowerShell 还原含特殊字符参数并在受污染 PSModulePath 下加载 Security 模块",
  { skip: process.platform !== "win32" },
  () => {
    const values = ["C:\\Program Files\\T'Code;测试\\helper.exe", "value with spaces & symbols"];
    const output = execFileSync(
      "powershell.exe",
      createEncodedPowerShellArgs(
        "[Console]::Out.Write($tcodeArg0 + [Environment]::NewLine + $tcodeArg1)",
        values,
      ),
      { encoding: "utf8" },
    );
    assert.deepEqual(output.split(/\r?\n/), values);

    const securityOutput = execFileSync(
      "powershell.exe",
      createWindowsPowerShellSecurityArgs(
        "$signature=Microsoft.PowerShell.Security\\Get-AuthenticodeSignature -LiteralPath $tcodeArg0;[Console]::Out.Write($null -ne $signature)",
        [process.execPath],
      ),
      {
        encoding: "utf8",
        env: { ...process.env, PSModulePath: "Z:\\tcode-invalid-psmodulepath" },
      },
    );
    assert.equal(securityOutput, "True");
  },
);

function createMockExec(result, options = {}) {
  const calls = [];
  const execFileImpl = (...args) => {
    calls.push(args);
    const command = decodeCommand(args[1]);
    const output = command
      .match(
        /\$tcodeSignatureOutput='((?:[^'\u2018\u2019\u201A\u201B]|(['\u2018\u2019\u201A\u201B])\2)*)';/,
      )?.[1]
      ?.replace(/(['\u2018\u2019\u201A\u201B])\1/g, "$1");
    const callback = args.at(-1);
    if (options.error) {
      callback(options.error, "", "");
    } else if (output && options.output !== "missing") {
      void writeFile(output, options.output ?? `\uFEFF${JSON.stringify(result)}`, "utf8").then(
        () => callback(null, "", options.stderr ?? ""),
        (error) => callback(error, "", ""),
      );
    } else {
      callback(null, "", options.stderr ?? "");
    }
    return {};
  };
  return { calls, execFileImpl };
}

test("Authenticode 校验在模拟输出、无效状态与故障路径下按契约放行或拒绝", async () => {
  for (const subject of [
    "CN=Original Publisher, O=Original, C=US",
    "CN=换发证书, O=测试公司, C=CN",
  ]) {
    const mock = createMockExec({ status: 0, subject });
    assert.equal(
      await verifyWindowsAuthenticodeSignature("C:\\Program Files\\Example';&.exe", {
        execFileImpl: mock.execFileImpl,
      }),
      null,
    );
    const command = decodeCommand(mock.calls[0][1]);
    assert.ok(command.includes("Get-AuthenticodeSignature -LiteralPath $tcodeArg0"));
    assert.ok(command.includes("Example'';&.exe"));
  }

  for (const bad of [
    { status: 2, subject: "CN=Unsigned" },
    { status: 1, subject: "CN=Tampered" },
    { status: 0, subject: "" },
    { status: "0", subject: "CN=Malformed" },
  ]) {
    const mock = createMockExec(bad);
    assert.notEqual(
      await verifyWindowsAuthenticodeSignature("C:\\example.exe", {
        execFileImpl: mock.execFileImpl,
      }),
      null,
    );
  }

  for (const failure of [
    { error: new Error("PowerShell unavailable") },
    { stderr: "actual module error" },
    { output: "missing" },
    { output: "not JSON" },
  ]) {
    const mock = createMockExec({ status: 0, subject: "CN=Example" }, failure);
    await assert.rejects(() =>
      verifyWindowsAuthenticodeSignature("C:\\example.exe", {
        execFileImpl: mock.execFileImpl,
      }),
    );
  }
});

test(
  "真实 Windows Authenticode 校验在 FullLanguage 与 ConstrainedLanguage 下均正确识别",
  { skip: process.platform !== "win32", timeout: 30000 },
  async () => {
    const signed = join(
      process.env.SystemRoot ?? "C:\\Windows",
      "System32",
      "WindowsPowerShell",
      "v1.0",
      "powershell.exe",
    );
    assert.equal(await verifyWindowsAuthenticodeSignature(signed), null);

    for (const mode of ["FullLanguage", "ConstrainedLanguage"]) {
      const execFileImpl = (...args) => {
        const command = decodeCommand(args[1]);
        const encoded = Buffer.from(
          `$ExecutionContext.SessionState.LanguageMode='${mode}';${command}`,
          "utf16le",
        ).toString("base64");
        return childProcess.execFile(
          args[0],
          [...args[1].slice(0, -1), encoded],
          { ...args[2], env: { ...process.env, PSModulePath: "Z:\\invalid-modules" } },
          args[3],
        );
      };
      const unicodeTemp = await mkdtemp(join(tmpdir(), "tcode-sig-\u2018\u2019\u201A\u201B-"));
      const root = await mkdtemp(join(unicodeTemp, "sig-测试'\u2018\u2019-"));
      const origTemp = process.env.TEMP;
      const origTmp = process.env.TMP;
      try {
        process.env.TEMP = unicodeTemp;
        process.env.TMP = unicodeTemp;
        const unsigned = join(root, "unsigned';&.exe");
        await writeFile(unsigned, "not a signed executable");
        assert.notEqual(await verifyWindowsAuthenticodeSignature(unsigned, { execFileImpl }), null);
        const signedCopy = join(root, "signed';&.exe");
        await copyFile(signed, signedCopy);
        assert.equal(await verifyWindowsAuthenticodeSignature(signedCopy, { execFileImpl }), null);
      } finally {
        if (origTemp === undefined) delete process.env.TEMP;
        else process.env.TEMP = origTemp;
        if (origTmp === undefined) delete process.env.TMP;
        else process.env.TMP = origTmp;
        await rm(unicodeTemp, { recursive: true, force: true });
      }
    }
  },
);
