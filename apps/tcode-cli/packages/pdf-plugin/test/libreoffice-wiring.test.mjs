import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";

const PLUGIN_DIR = fileURLToPath(new URL("../", import.meta.url));
const LOCAL_PYTHON = findPython();

function findPython() {
  const candidates = process.platform === "win32" ? ["python", "python3"] : ["python3", "python"];
  for (const candidate of candidates) {
    const result = spawnSync(candidate, ["-c", "import sys; print(sys.executable)"], {
      encoding: "utf8",
    });
    if (result.status === 0 && result.stdout.trim()) return result.stdout.trim();
  }
  return null;
}

function createEnvironment(binDir) {
  const env = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (key.toLowerCase() === "path") continue;
    env[key] = value;
  }
  env.PATH = `${binDir}${delimiter}${process.env.PATH ?? process.env.Path ?? ""}`;
  env.PYTHONDONTWRITEBYTECODE = "1";
  env.PYTHONIOENCODING = "utf-8";
  env.PYTHONUTF8 = "1";
  return env;
}

function createFakeExecutable(binDir) {
  mkdirSync(binDir, { recursive: true });
  const executable = join(binDir, process.platform === "win32" ? "soffice.cmd" : "soffice");
  writeFileSync(executable, "@echo off\r\n", "ascii");
  if (process.platform !== "win32") chmodSync(executable, 0o755);
}

test(
  "convert.office 与 env 探测经统一启动器执行，并在缺失或覆盖输入时明确失败",
  { skip: !LOCAL_PYTHON && "需要本地 Python 解释器" },
  () => {
    const workspace = mkdtempSync(join(tmpdir(), "tcode-pdf-wiring-"));
    try {
      const binDir = join(workspace, "bin");
      createFakeExecutable(binDir);
      const scriptsDir = join(PLUGIN_DIR, "skills", "pdf", "scripts");
      const script = String.raw`
import contextlib
import importlib.util
import io
import json
import pathlib
import sys

root = pathlib.Path(sys.argv[1])
plugin_dir = pathlib.Path(sys.argv[2])
scripts_dir = pathlib.Path(sys.argv[3])
sys.path.insert(0, str(plugin_dir / "scripts"))

import tcode_libreoffice

calls = []

async def fake_execute(executable, arguments, profile, env, timeout):
    calls.append({
        "executable": str(executable),
        "arguments": list(arguments),
        "profile": str(profile),
        "timeout": timeout,
    })
    profile_note = pathlib.Path(profile)
    assert profile_note.name == "profile", profile_note
    assert profile_note.parent.name.startswith("tcode-libreoffice-"), profile_note
    if "--version" in arguments:
        return (0, "LibreOffice 25.8.7 test\n", "")
    if "--convert-to" in arguments:
        outdir = pathlib.Path(arguments[arguments.index("--outdir") + 1])
        source = pathlib.Path(arguments[-1])
        (outdir / (source.stem + ".pdf")).write_bytes(b"%PDF-1.4\n% fixture\n")
        return (0, "", "")
    return (2, "", "unexpected arguments: " + repr(arguments))

tcode_libreoffice._execute = fake_execute
spec = importlib.util.spec_from_file_location("pdf_skill", scripts_dir / "pdf.py")
pdf = importlib.util.module_from_spec(spec)
spec.loader.exec_module(pdf)

status, detail = pdf._probe_libreoffice()
assert (status, detail) == ("ok", "system: 25.8.7"), (status, detail)

src = root / "input.docx"
src.write_bytes(b"fixture docx")
out = root / "out" / "result.pdf"
stdout = io.StringIO()
with contextlib.redirect_stdout(stdout):
    try:
        pdf.convert_office([str(src), "-o", str(out)])
        raise AssertionError("convert.office did not exit")
    except SystemExit as error:
        assert error.code == 0, error.code
payload = json.loads(stdout.getvalue())
assert payload["status"] == "success", payload
assert payload["data"]["output"] == str(out.resolve()), payload
assert payload["data"]["libreoffice_source"] == "system", payload
assert out.read_bytes().startswith(b"%PDF-"), out.read_bytes()
conversion = next(call for call in calls if "--convert-to" in call["arguments"])
assert conversion["arguments"][1] == "pdf", conversion
assert "--env:UserInstallation=file:///tmp/unsafe" not in conversion["arguments"], conversion
assert all(not arg.lower().startswith("-env:userinstallation=") for arg in conversion["arguments"])

calls.clear()
stderr = io.StringIO()
with contextlib.redirect_stderr(stderr):
    try:
        pdf.convert_office([str(src), "-o", str(src)])
        raise AssertionError("expected OutputOverwritesInput")
    except SystemExit as error:
        assert error.code == 4, error.code
payload = json.loads(stderr.getvalue())
assert payload["error"] == "OutputOverwritesInput", payload
assert not calls, calls

async def no_system_candidates(env):
    return []

original_candidates = tcode_libreoffice._system_candidates
tcode_libreoffice._system_candidates = no_system_candidates
try:
    missing = root / "out" / "missing.pdf"
    stderr = io.StringIO()
    with contextlib.redirect_stderr(stderr):
        try:
            pdf.convert_office([str(src), "-o", str(missing)])
            raise AssertionError("expected DependencyMissing")
        except SystemExit as error:
            assert error.code == 69, error.code
    payload = json.loads(stderr.getvalue())
    assert payload["error"] == "DependencyMissing", payload
    assert "离线" in payload["message"], payload
    assert not missing.exists()
finally:
    tcode_libreoffice._system_candidates = original_candidates

print("PDF_LIBREOFFICE_WIRING_OK")
`;
      const result = spawnSync(
        LOCAL_PYTHON,
        ["-B", "-c", script, workspace, PLUGIN_DIR, scriptsDir],
        {
          cwd: workspace,
          env: createEnvironment(binDir),
          encoding: "utf8",
          timeout: 30_000,
        },
      );
      assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
      assert.match(result.stdout, /PDF_LIBREOFFICE_WIRING_OK/u);
    } finally {
      rmSync(workspace, { recursive: true, force: true });
    }
  },
);
