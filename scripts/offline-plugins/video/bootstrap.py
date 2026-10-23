"""独立启动进程负责本地解包和完整性检查；完成后才在同一进程建立 MCP 事件循环。"""
from __future__ import annotations

import hashlib
import importlib.metadata
import ipaddress
import io
import json
import msvcrt
import os
from pathlib import Path
import runpy
import shutil
import site
import socket
import subprocess
import sys
import time
import tarfile
import urllib.parse
import urllib.request


def digest(path: Path) -> str:
    """流式检查大文件，不把整个 FFmpeg 或运行库载入内存。"""
    result = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            result.update(block)
    return result.hexdigest()


def external_path(path: Path) -> str:
    """Python 文件校验使用扩展路径；传给 Node 的入口和环境使用普通路径，避免被错误拆成 C:。"""
    text = str(path)
    if text.startswith("\\\\?\\UNC\\"):
        return "\\\\" + text[8:]
    return text[4:] if text.startswith("\\\\?\\") else text


def contained(root: Path, name: str) -> Path:
    """归档路径及已落盘真实路径必须同时处于指定目录，拒绝符号链接和盘符逃逸。"""
    parts = name.split("/")
    if "\\" in name or any(p in ("", ".", "..") or ":" in p or "\0" in p for p in parts):
        raise ValueError(f"离线归档路径无效：{name}")
    target = root.joinpath(*parts)
    if not target.resolve().is_relative_to(root.resolve()):
        raise ValueError(f"离线归档路径越界：{name}")
    return target


def verify_files(directory: Path, records: list[dict]) -> None:
    for record in records:
        path = contained(directory, record["file"])
        if path.is_symlink() or not path.is_file() or path.stat().st_size != record["bytes"] or digest(path) != record["sha256"]:
            raise RuntimeError(f"离线运行文件缺失或校验失败：{record['file']}")


def prepare_runtime(plugin: Path, data: Path, manifest: dict) -> Path:
    """两项 MCP 共用一份按摘要隔离的运行环境；操作系统文件锁随进程退出自动释放。"""
    # 用户目录和 npm 的嵌套依赖可能超过传统 Win32 长度限制；使用扩展路径，不改系统注册表。
    path = str((data / "runtime" / manifest["payloadSha256"][:20]).resolve())
    root = Path(path if path.startswith("\\\\?\\") else "\\\\?\\" + path)
    root.mkdir(parents=True, exist_ok=True)
    with (root / ".lock").open("a+b") as lock:
        if lock.tell() == 0:
            lock.write(b"0")
            lock.flush()
        deadline = time.monotonic() + 180
        while True:
            try:
                lock.seek(0)
                msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
                break
            except OSError:
                if time.monotonic() >= deadline:
                    raise RuntimeError("另一个插件进程仍在初始化离线环境，请稍后重试。")
                time.sleep(0.1)
        try:
            ready = root / ".ready.json"
            if ready.is_file():
                verify_files(root, manifest["files"])
                return root
            archive = root / ".payload.tar.xz"
            hasher = hashlib.sha256()
            with archive.open("wb") as output:
                for record in manifest["chunks"]:
                    chunk = contained(plugin, record["file"])
                    if chunk.stat().st_size != record["bytes"] or digest(chunk) != record["sha256"]:
                        raise RuntimeError(f"离线运行分片校验失败：{record['file']}")
                    with chunk.open("rb") as stream:
                        for block in iter(lambda: stream.read(1024 * 1024), b""):
                            hasher.update(block)
                            output.write(block)
            if archive.stat().st_size != manifest["payloadBytes"] or hasher.hexdigest() != manifest["payloadSha256"]:
                raise RuntimeError("离线运行归档摘要不符")
            if manifest.get("payloadFormat") != "tar.xz":
                raise RuntimeError("离线运行归档格式不受支持")
            expected = {r["file"]: r for r in manifest["files"]}
            seen, expanded = set(), 0
            with tarfile.open(archive, mode="r|xz") as source:
                for entry in source:
                    expanded += entry.size
                    if len(seen) >= 100_000 or expanded > 2 * 1024 ** 3:
                        raise RuntimeError("离线运行归档超过解包限制")
                    if not entry.isfile() or entry.name in seen or entry.name not in expected or entry.size != expected[entry.name]["bytes"]:
                        raise RuntimeError(f"离线归档含不支持或与清单不符的条目：{entry.name}")
                    seen.add(entry.name)
                    target = contained(root, entry.name)
                    target.parent.mkdir(parents=True, exist_ok=True)
                    with source.extractfile(entry) as src, target.open("wb") as dst:
                        shutil.copyfileobj(src, dst)
            if seen != set(expected):
                raise RuntimeError("离线运行归档与文件清单不一致")
            verify_files(root, manifest["files"])
            temporary = root / ".ready.next.json"
            temporary.write_text(json.dumps({"payloadSha256": manifest["payloadSha256"]}), encoding="utf-8")
            os.replace(temporary, ready)
            # 仅释放本进程已经校验并展开的单个中间文件，保留所有运行文件和用户项目。
            archive.unlink()
            return root
        finally:
            lock.seek(0)
            msvcrt.locking(lock.fileno(), msvcrt.LK_UNLCK, 1)


def restrict_network() -> None:
    """素材请求只连接明确的回环、RFC1918 和 IPv6 内网地址，重定向后的连接同样检查。"""
    networks = tuple(ipaddress.ip_network(n) for n in ("127.0.0.0/8", "10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "::1/128", "fc00::/7"))
    original = socket.socket.connect
    original_ex = socket.socket.connect_ex
    original_open = urllib.request.OpenerDirector.open

    def check_host(host, port, family=socket.AF_UNSPEC, kind=socket.SOCK_STREAM):
        resolved = socket.getaddrinfo(host, port, family, kind)
        for result in resolved:
            ip = ipaddress.ip_address(result[4][0])
            if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped:
                ip = ip.ipv4_mapped
            if not any(ip in network for network in networks):
                raise OSError("video2code 离线模式禁止连接互联网，请使用内网素材。")
        return resolved

    def checked_address(sock, address):
        if sock.family in (socket.AF_INET, socket.AF_INET6):
            resolved = check_host(address[0], address[1], sock.family, sock.type)
            # 固定已检查的数字地址，避免检查后再次解析同一主机名得到另一个公网地址。
            return resolved[0][4]
        return address

    def connect(sock, address):
        return original(sock, checked_address(sock, address))

    def connect_ex(sock, address):
        return original_ex(sock, checked_address(sock, address))

    socket.socket.connect = connect
    socket.socket.connect_ex = connect_ex

    def open_url(opener, fullurl, data=None, timeout=socket._GLOBAL_DEFAULT_TIMEOUT):
        url = urllib.parse.urlsplit(fullurl.full_url if isinstance(fullurl, urllib.request.Request) else fullurl)
        if url.scheme in ("http", "https"):
            # 在选择代理之前核对目标；只限制 TCP 对端会让内网代理替公网素材请求绕过离线规则。
            check_host(url.hostname, url.port or (443 if url.scheme == "https" else 80))
        return original_open(opener, fullurl, data, timeout)

    urllib.request.OpenerDirector.open = open_url


def environment_check(runtime: Path) -> None:
    """只读取本地能力；--fix 不触发 pip、npm、registry 探测或软件安装。"""
    import cv2
    import numpy
    import PIL
    # MCP 的版本元数据不足以证明旧版 SDK 与 Pydantic 兼容，体检必须加载实际服务器入口。
    from mcp.server.fastmcp import FastMCP
    result = {"ready": True, "platform": "win32-x64", "python": sys.version.split()[0], "mcp": importlib.metadata.version("mcp"), "mcpServerReady": callable(FastMCP), "pydantic": importlib.metadata.version("pydantic"), "opencv": cv2.__version__, "numpy": numpy.__version__, "pillow": PIL.__version__, "runtime": str(runtime), "networkInstall": False}
    for name, command in (("node", [os.environ["V2C_NODE_BIN"], "--version"]), ("ffmpeg", [str(runtime / "ffmpeg/ffmpeg.exe"), "-version"]), ("ffprobe", [str(runtime / "ffmpeg/ffprobe.exe"), "-version"])):
        output = subprocess.run(command, check=True, capture_output=True, text=True, encoding="utf-8")
        result[name] = output.stdout.splitlines()[0]
    print(json.dumps(result, ensure_ascii=False))


def main() -> None:
    plugin, data = Path(sys.argv[1]).resolve(), Path(sys.argv[2]).resolve()
    mode, args = sys.argv[3], sys.argv[4:]
    manifest = json.loads((plugin / "runtime-manifest.json").read_text(encoding="utf-8"))
    if sys.platform != "win32" or manifest.get("platform") != "win32-x64":
        raise RuntimeError("本离线运行环境只支持 Windows x64。")
    verify_files(plugin, manifest["seed"])
    if mode == "hook-env":
        # 此处只提供宿主传入的数据目录及包内入口，不执行大型解包、后台预热或联网探测。
        pointer_root = Path.cwd() / ".v2c"
        pointer_root.mkdir(parents=True, exist_ok=True)
        pointer = {"pluginRoot": str(plugin), "dataRoot": str(data)}
        (pointer_root / "tcode-runtime.json").write_text(json.dumps(pointer), encoding="utf-8")
        (pointer_root / "plugin_root").write_text(str(plugin), encoding="utf-8")
        print(f'视频离线入口："{sys.executable}" -X utf8 -B "{plugin / "scripts/bootstrap.py"}" "{plugin}" "{data}" <命令>\n'
              '命令：env-check、init-webapp、build、ffmpeg、ffprobe、python、node。无需系统 Python、Node、FFmpeg；不执行 pip/npm 安装。')
        return
    if mode == "hook":
        # 普通会话也触发这些检查，不能为每条消息都初始化并扫描完整媒体与网页运行环境。
        allowed = {"check_video_input.py", "check_url_input.py", "check_plan_first.py", "check_closeout.py"}
        script = Path(args[0]).resolve() if len(args) == 1 else None
        if not script or script.parent != (plugin / "hooks").resolve() or script.name not in allowed:
            raise RuntimeError("离线 Hook 入口只接受插件内已声明的检查脚本。")
        os.environ.update({"CLAUDE_PLUGIN_DATA": str(data), "TCODE_PLUGIN_DATA": str(data), "CLAUDE_PROJECT_DIR": os.environ.get("TCODE_PROJECT_DIR", str(Path.cwd()))})
        sys.path.insert(0, str(script.parent))
        payload = sys.stdin.read()
        if script.name == "check_video_input.py":
            from offline_hook_paths import local_videos
            try:
                prompt = json.loads(payload).get("prompt", "")
            except (ValueError, AttributeError):
                prompt = ""
            if next(local_videos(prompt, Path(os.environ["CLAUDE_PROJECT_DIR"])), None):
                runtime = prepare_runtime(plugin, data, manifest)
                site.addsitedir(str(runtime / "python-site"))
        restrict_network()
        sys.stdin = io.StringIO(payload)
        sys.argv = [str(script)]
        runpy.run_path(str(script), run_name="__main__")
        return
    runtime = prepare_runtime(plugin, data, manifest)
    site.addsitedir(str(runtime / "python-site"))
    node = Path(external_path(runtime / "node/node.exe"))
    os.environ.update({"V2C_RUNTIME_ROOT": external_path(runtime), "V2C_NODE_BIN": str(node), "V2C_NPM_CLI": external_path(runtime / "node/node_modules/npm/bin/npm-cli.js"), "V2C_PLUGIN_ROOT": str(plugin), "CLAUDE_PLUGIN_ROOT": str(plugin), "CLAUDE_PROJECT_DIR": os.environ.get("TCODE_PROJECT_DIR", str(Path.cwd())), "npm_config_offline": "true", "npm_config_audit": "false", "npm_config_fund": "false", "npm_config_update_notifier": "false", "npm_config_cache": str(data / "npm-cache"), "npm_config_logs_max": "0"})
    os.environ.update({"TCODE_PLUGIN_ROOT": str(plugin), "TCODE_PLUGIN_DATA": str(data), "PYTHONUTF8": "1", "PYTHONIOENCODING": "utf-8", "PYTHONDONTWRITEBYTECODE": "1"})
    os.environ["PATH"] = os.pathsep.join((external_path(runtime / "node"), external_path(runtime / "ffmpeg"), os.environ.get("PATH", "")))
    restrict_network()
    if mode == "env-check":
        environment_check(runtime)
    elif mode in ("runtime", "video"):
        # 已定位到工具线程首次导入 NumPy 原生模块时停滞；在创建 MCP 事件循环和执行器之前完成加载。
        import numpy
        import cv2
        from PIL import Image
        runpy.run_path(str(plugin / "mcp" / f"{mode}_server.py"), run_name="__main__")
    elif mode == "python":
        if not args:
            raise RuntimeError("请指定本地 Python 脚本。")
        sys.argv = args
        # 与直接执行脚本保持一致，原版审计和 Hook 会导入同目录的辅助模块。
        sys.path.insert(0, str(Path(args[0]).resolve().parent))
        runpy.run_path(args[0], run_name="__main__")
    elif mode in ("init-webapp", "relink", "build"):
        raise SystemExit(subprocess.call([str(node), str(plugin / "scripts/offline-webapp.mjs"), mode, *args]))
    elif mode == "node":
        # 用户项目的初始化数据和服务入口复用同一随包 Node，不依赖系统安装或原生数据库扩展。
        raise SystemExit(subprocess.call([str(node), *args]))
    elif mode in ("ffmpeg", "ffprobe"):
        # 该入口只处理本地录像；远端素材先通过受限的素材工具取得，不能让原生程序另开公网连接。
        raise SystemExit(subprocess.call([str(runtime / "ffmpeg" / f"{mode}.exe"), "-protocol_whitelist", "file,pipe,data", *args]))
    else:
        raise RuntimeError(f"未知离线运行命令：{mode}")


if __name__ == "__main__":
    main()
