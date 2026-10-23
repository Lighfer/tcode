"""视频提示与网址提示共用路径识别，保留 Windows 盘符及明确引用的空格目录。"""
import re
from pathlib import Path

VIDEO_PATH = re.compile(
    r'''["“'](?P<quoted>[^"”'\r\n]+\.(?:mp4|mov|webm|mkv|avi))["”']|(?P<plain>[^\s'"()\[\]<>,;，、。!?]+\.(?:mp4|mov|webm|mkv|avi)\b)''',
    re.IGNORECASE,
)


def local_videos(prompt: str, project: Path):
    """只返回确实存在的本地文件；网址、无效路径和未明确引用的空格路径不构成输入。"""
    seen = set()
    for match in VIDEO_PATH.finditer(prompt):
        text = match.group("quoted") or match.group("plain")
        if text.startswith(("http://", "https://")):
            continue
        path = Path(text)
        # 输入提示只探测本机文件，不能因为一段 UNC 文本就自动建立远程文件共享连接。
        if path.drive.startswith("\\\\"):
            continue
        try:
            path = (path if path.is_absolute() else project / path).resolve()
            if path not in seen and path.is_file():
                seen.add(path)
                yield path
        except (ValueError, OSError):
            continue
