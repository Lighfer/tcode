"""旧网页脚本和环境检查只转交同一个离线入口，保留原初始化能力而不调用系统工具。"""
import json
import os
from pathlib import Path
import subprocess
import sys

plugin = Path(__file__).resolve().parent.parent
data = os.environ.get("TCODE_PLUGIN_DATA")
if not data:
    pointer_file = Path.cwd() / ".v2c/tcode-runtime.json"
    pointer = json.loads(pointer_file.read_text(encoding="utf-8")) if pointer_file.is_file() else {}
    if Path(pointer.get("pluginRoot", ".")).resolve() == plugin:
        data = pointer.get("dataRoot")
if not data:
    raise RuntimeError("请在已经启用视频插件的会话中执行，或使用会话开始时展示的完整离线命令。")
raise SystemExit(subprocess.call([sys.executable, "-X", "utf8", "-B", str(plugin / "scripts/bootstrap.py"), str(plugin), data, *sys.argv[1:]]))
