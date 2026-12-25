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
  "xlsx.py recalc 经统一启动器执行重算宏并正确处理失败收据与缺失入口",
  { skip: !LOCAL_PYTHON && "需要本地 Python 解释器" },
  () => {
    const workspace = mkdtempSync(join(tmpdir(), "tcode-xlsx-wiring-"));
    try {
      const binDir = join(workspace, "bin");
      createFakeExecutable(binDir);
      const scriptsDir = join(PLUGIN_DIR, "skills", "xlsx");
      const script = String.raw`
import asyncio
import importlib.util
import json
import pathlib
import sys
import types

root = pathlib.Path(sys.argv[1])
plugin_dir = pathlib.Path(sys.argv[2])
skill_dir = pathlib.Path(sys.argv[3])
sys.path.insert(0, str(plugin_dir / "scripts"))

import tcode_libreoffice

class StubCell:
    def __init__(self, value, coordinate="A1"):
        self.value = value
        self.coordinate = coordinate

class StubSheet:
    def __init__(self, rows):
        self.rows = rows
    def iter_rows(self):
        for row in self.rows:
            yield [StubCell(value, "A1") for value in row]

class StubWorkbook:
    def __init__(self, data_only):
        self.sheetnames = ["Sheet1"]
        self.data_only = data_only
    def __getitem__(self, name):
        assert name == "Sheet1"
        return StubSheet([[3]] if self.data_only else [["=SUM(A1:A2)"]])
    def close(self):
        pass

pkg = types.ModuleType("openpyxl")
pkg.load_workbook = lambda filename, data_only=False: StubWorkbook(data_only)
pkg.Workbook = object
utils = types.ModuleType("openpyxl.utils")
utils.get_column_letter = lambda index: chr(64 + index)
utils.column_index_from_string = lambda text: ord(text[0]) - 64
cell_module = types.ModuleType("openpyxl.utils.cell")
cell_module.coordinate_from_string = lambda text: (
    text.rstrip("0123456789"),
    int(text[len(text.rstrip("0123456789")):]),
)
sys.modules["openpyxl"] = pkg
sys.modules["openpyxl.utils"] = utils
sys.modules["openpyxl.utils.cell"] = cell_module

calls = []

async def successful_execute(executable, arguments, profile, env, timeout):
    calls.append(list(arguments))
    profile_path = pathlib.Path(profile)
    assert profile_path.name == "profile", profile_path
    assert profile_path.parent.name.startswith("tcode-libreoffice-"), profile_path
    if "--version" in arguments:
        return (0, "LibreOffice 25.8.7 test\n", "")
    if "--nodefault" in arguments:
        macro = profile_path / "user" / "basic" / "Standard" / "TCode.xba"
        assert macro.is_file(), macro
        text = macro.read_text(encoding="utf-8")
        assert "__TCODE_INPUT_URI__" not in text
        assert "__TCODE_RECEIPT_URI__" not in text
        assert (root / "book.xlsx").resolve().as_uri() in text
        (profile_path / "recalculation-result.txt").write_text("ok", encoding="utf-8")
        return (0, "", "")
    return (2, "", "unexpected arguments: " + repr(arguments))

tcode_libreoffice._execute = successful_execute
spec = importlib.util.spec_from_file_location("xlsx_skill", skill_dir / "xlsx.py")
xlsx = importlib.util.module_from_spec(spec)
spec.loader.exec_module(xlsx)

book = root / "book.xlsx"
book.write_bytes(b"fixture workbook")
result = xlsx._libreoffice_recalc(str(book), timeout=12)
assert result["status"] == "success", result
assert result["total_errors"] == 0, result
assert result["total_formulas"] == 1, result
assert result["libreoffice_source"] == "system", result
assert result["libreoffice_version"] == "25.8.7", result
assert any("--nodefault" in args for args in calls), calls
assert any(
    any("Standard.TCode.RecalculateAndSave" in arg for arg in args)
    for args in calls
), calls
assert book.read_bytes() == b"fixture workbook"

async def failed_receipt_execute(executable, arguments, profile, env, timeout):
    profile_path = pathlib.Path(profile)
    if "--version" in arguments:
        return (0, "LibreOffice 25.8.7 test\n", "")
    (profile_path / "recalculation-result.txt").write_text(
        "error:1:fixture failure", encoding="utf-8"
    )
    return (0, "", "")

tcode_libreoffice._execute = failed_receipt_execute
failed = xlsx._libreoffice_recalc(str(book), timeout=12)
assert "error" in failed, failed
assert "Failed recalculation receipt" in failed["error"], failed
assert book.read_bytes() == b"fixture workbook"

async def missing_launcher(*args, **kwargs):
    raise xlsx.LibreOfficeUnavailable("未找到可运行的本地 LibreOffice。离线准备依赖后重试。")

original_launcher = xlsx.run_libreoffice
xlsx.run_libreoffice = missing_launcher
try:
    missing = xlsx._libreoffice_recalc(str(book), timeout=12)
finally:
    xlsx.run_libreoffice = original_launcher
assert "error" in missing, missing
assert "离线准备" in missing["error"], missing
assert book.read_bytes() == b"fixture workbook"

async def direct_missing_launcher():
    try:
        await tcode_libreoffice.run_libreoffice(
            ["--version"], candidate_paths=[], environment={}
        )
    except tcode_libreoffice.LibreOfficeUnavailable as error:
        assert "未找到可运行的本地 LibreOffice" in str(error), str(error)
    else:
        raise AssertionError("expected LibreOfficeUnavailable")

asyncio.run(direct_missing_launcher())
print("XLSX_LIBREOFFICE_WIRING_OK")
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
      assert.match(result.stdout, /XLSX_LIBREOFFICE_WIRING_OK/u);
    } finally {
      rmSync(workspace, { recursive: true, force: true });
    }
  },
);
