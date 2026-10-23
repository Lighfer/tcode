"""Windows 的 OpenCV 路径接口可能返回成功却写入错误文件名；统一用 Unicode 文件 API 读写编码字节。"""
import os
from pathlib import Path


def _file_path(value) -> Path:
    """长目录使用扩展路径，不修改系统设置；编解码器只接收内存字节，不再解释文件名。"""
    path = Path(value).absolute()
    if os.name != "nt":
        return path
    text = str(path)
    return Path(text if text.startswith("\\\\?\\") else
                "\\\\?\\UNC\\" + text[2:] if text.startswith("\\\\") else "\\\\?\\" + text)


def read_image(filename, flags=None):
    import cv2
    import numpy as np
    try:
        data = _file_path(filename).read_bytes()
    except OSError:
        return None
    if not data:
        return None
    return cv2.imdecode(np.frombuffer(data, dtype=np.uint8), cv2.IMREAD_COLOR if flags is None else flags)


def write_image(filename, image, params=None) -> bool:
    import cv2
    path = _file_path(filename)
    success, encoded = cv2.imencode(path.suffix, image, params or [])
    if not success:
        raise OSError(f"图片编码失败：{filename}")
    # 写入失败必须上报，不能继续输出“成功摄入零张图片”的结果。
    path.write_bytes(encoded.tobytes())
    return True
