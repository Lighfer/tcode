"""构建阶段使用固定嵌入式 Python，将运行环境写成标准 tar.xz；不依赖系统压缩程序。"""
import json
import lzma
from pathlib import Path
import sys
import tarfile


root, destination, manifest_path = map(Path, sys.argv[1:])
records = json.loads(manifest_path.read_text(encoding="utf-8"))
# 构建目录中的 npm 类型声明同样可能超过 Win32 长路径限制；不依赖机器注册表设置。
if sys.platform == "win32":
    absolute = str(root.resolve())
    root = Path(absolute if absolute.startswith("\\\\?\\") else
                "\\\\?\\UNC\\" + absolute[2:] if absolute.startswith("\\\\") else "\\\\?\\" + absolute)
# 两个 FFmpeg 程序和 npm 依赖具有大量重复字节；流式字典保留这些重复，满足既有下载上限。
filters = [{"id": lzma.FILTER_LZMA2, "dict_size": 128 * 1024 * 1024,
            "mode": lzma.MODE_FAST, "mf": lzma.MF_HC4, "nice_len": 32}]
with lzma.LZMAFile(destination, "wb", filters=filters) as compressed:
    with tarfile.open(fileobj=compressed, mode="w|", format=tarfile.PAX_FORMAT) as archive:
        for record in records:
            path = root / record["file"]
            if path.is_symlink() or not path.resolve().is_relative_to(root.resolve()):
                raise RuntimeError("构建目录包含越界路径或链接")
            info = tarfile.TarInfo(record["file"])
            info.size, info.mode, info.mtime = record["bytes"], 0o644, 1704067200
            with path.open("rb") as stream:
                archive.addfile(info, stream)
print(json.dumps({"payload": str(destination), "bytes": destination.stat().st_size}))
