import { createConnection, createServer, type Socket } from "node:net";
import { randomUUID } from "node:crypto";

type DesktopNativeIpcResult = { ok: true } | { ok: false; code: string };

/**
 * Windows 受限令牌可能可以创建命名管道，却不能连接自身管道。
 * Chromium 的子进程启动会对这种拒绝执行原生致命断言，因此先用可捕获的 Node IO 检查。
 * 这里只检查本次创建的管道，不扩大进程权限，也不改变平台的管道访问规则。
 */
export async function verifyDesktopNativeIpcAccess(
  platform: NodeJS.Platform = process.platform,
): Promise<DesktopNativeIpcResult> {
  if (platform !== "win32") return { ok: true };
  try {
    await probeWindowsNamedPipe();
    return { ok: true };
  } catch (error) {
    const code =
      error && typeof error === "object" && "code" in error && typeof error.code === "string"
        ? error.code
        : "UNKNOWN";
    return { ok: false, code };
  }
}

function probeWindowsNamedPipe(): Promise<void> {
  return new Promise((resolve, reject) => {
    const name = `\\\\.\\pipe\\tcode-startup-${process.pid}-${randomUUID()}`;
    const server = createServer();
    const accepted = new Set<Socket>();
    let client: Socket | undefined;
    let finished = false;
    const deadline = setTimeout(() => {
      const error = Object.assign(new Error("本机进程通信检查超时"), { code: "ETIMEDOUT" });
      finish(error);
    }, 3_000);

    /** 所有结果共用一次收尾，先释放两端连接，再等待监听器关闭后返回。 */
    function finish(error?: unknown): void {
      if (finished) return;
      finished = true;
      clearTimeout(deadline);
      client?.destroy();
      for (const socket of accepted) socket.destroy();
      server.close(() => {
        if (error) reject(error);
        else resolve();
      });
    }

    server.on("connection", (socket) => {
      // 期限到达后仍可能收到已在内核中排队的连接；立即释放，避免阻塞 close 回调。
      if (finished) {
        socket.destroy();
        return;
      }
      accepted.add(socket);
      socket.once("close", () => accepted.delete(socket));
    });
    server.once("error", finish);
    try {
      server.listen(name, () => {
        if (finished) {
          server.close();
          return;
        }
        try {
          client = createConnection(name);
          client.once("connect", () => finish());
          client.once("error", finish);
        } catch (error) {
          finish(error);
        }
      });
    } catch (error) {
      finish(error);
    }
  });
}
