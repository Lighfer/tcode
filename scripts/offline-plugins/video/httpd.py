"""Windows 后台静态服务使用随包解释器，明确隔离 MCP 协议输入和控制台。"""
import json
import os
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from queue import Empty, Queue
from socketserver import TCPServer
import subprocess
import sys
from threading import Thread
from pathlib import Path


def start_httpd(directory: Path, port: int) -> subprocess.Popen:
    """核对本进程的监听就绪消息后返回；其它服务占用同一端口不算成功。"""
    # 原启动方式在 Windows MCP 工具线程中可停在解释器入口之前。静态服务不读输入，
    # 因此不继承 MCP 标准输入；无窗口启动避免后台服务依赖父进程的控制台状态。
    process = subprocess.Popen(
        [sys.executable, "-X", "utf8", "-B", str(Path(__file__).resolve()), "serve", str(port)],
        cwd=str(directory), stdin=subprocess.DEVNULL,
        stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
    )
    result = Queue(maxsize=1)

    def read_ready():
        # 一条固定长度的消息足以证明监听完成，避免从后台进程读取无界输出。
        try:
            result.put(process.stdout.readline(4096))
        except OSError:
            result.put(b"")

    reader = Thread(target=read_ready, daemon=True)
    reader.start()
    try:
        try:
            message = json.loads(result.get(timeout=30))
        except Empty as error:
            raise RuntimeError("本地静态服务未在启动期限内就绪，请检查随包运行环境。") from error
        except (ValueError, TypeError) as error:
            raise RuntimeError("本地静态服务启动失败，未收到有效的就绪消息。") from error
        if message != {"ready": True, "pid": process.pid, "port": port} or process.poll() is not None:
            raise RuntimeError("本地静态服务启动失败，就绪消息与本次进程不一致。")
        reader.join(timeout=1)
        process.stdout.close()
        return process
    except BaseException:
        if process.poll() is None:
            process.terminate()
            try:
                process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait()
        reader.join(timeout=1)
        process.stdout.close()
        raise


def serve(port: int) -> None:
    """只服务当前部署目录；绑定成功后通知父进程，不进行 DNS 或公网访问。"""
    class LoopbackServer(ThreadingHTTPServer):
        def server_bind(self):
            # HTTPServer 的默认实现会反向解析主机名；本服务只绑定数字回环地址，无需解析。
            TCPServer.server_bind(self)
            self.server_name = "localhost"
            self.server_port = self.server_address[1]

    with LoopbackServer(("127.0.0.1", port), SimpleHTTPRequestHandler) as server:
        print(json.dumps({"ready": True, "pid": os.getpid(), "port": port}), flush=True)
        server.serve_forever()


if __name__ == "__main__":
    if len(sys.argv) != 3 or sys.argv[1] != "serve":
        raise RuntimeError("静态服务启动参数不完整。")
    serve(int(sys.argv[2]))
