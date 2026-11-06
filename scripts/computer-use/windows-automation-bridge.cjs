"use strict";
const { spawn } = require("node:child_process");
const { createInterface } = require("node:readline");
const { join } = require("node:path");
const executable = join(__dirname, "windows-uia-bridge.exe");

function startBridge(args) {
  // Windows 的父 Node 进程退出可能同时终止其子进程；独立进程组让桥接程序有机会在 EOF / 父进程退出后恢复剪贴板。
  const child = spawn(executable, args, {
    detached: true,
    windowsHide: true,
    stdio: ["pipe", "pipe", "pipe"],
  });
  const pending = new Map();
  let sequence = 0;
  let closed = false;
  const exited = new Promise((resolve) => child.once("close", resolve));
  const rejectPending = () => {
    closed = true;
    for (const item of pending.values()) {
      clearTimeout(item.timeout);
      item.reject(new Error("Windows 桥接进程已退出"));
    }
    pending.clear();
  };
  child.once("error", rejectPending);
  child.once("close", rejectPending);
  child.stdin.on("error", rejectPending);
  child.stderr.resume();
  createInterface({ input: child.stdout }).on("line", (line) => {
    try {
      const response = JSON.parse(line);
      const item = pending.get(response.id);
      if (item) {
        pending.delete(response.id);
        clearTimeout(item.timeout);
        item.resolve(response.result);
      }
    } catch {
      rejectPending();
    }
  });
  return {
    child,
    exited,
    command(op, properties = {}) {
      return new Promise((resolve, reject) => {
        if (closed) {
          reject(new Error("Windows 桥接进程已退出"));
          return;
        }
        const id = ++sequence;
        const timeout = setTimeout(() => {
          pending.delete(id);
          // 请求失败时关闭输入，由桥接程序自己的 finally 恢复剪贴板，不直接杀掉借用者。
          child.stdin.end();
          reject(new Error("Windows 桥接请求超时"));
        }, 10000);
        pending.set(id, { resolve, reject, timeout });
        child.stdin.write(JSON.stringify({ id, op, ...properties }) + "\n", (error) => {
          if (error) {
            pending.delete(id);
            clearTimeout(timeout);
            reject(error);
          }
        });
      });
    },
  };
}

async function selectWindowsText(request) {
  const child = spawn(executable, [], { windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
  let output = "";
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk) => {
    output += chunk;
    if (output.length > 8192) child.kill();
  });
  child.stderr.resume();
  child.stdin.on("error", () => {});
  const result = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => child.kill(), 10000);
    child.once("error", (error) => {
      clearTimeout(timeout);
      reject(error);
    });
    child.once("close", (code) => {
      clearTimeout(timeout);
      try {
        if (code !== 0) throw new Error("Windows 文本选择桥接进程异常退出");
        resolve(JSON.parse(output.replace(/^\uFEFF/, "")));
      } catch (error) {
        reject(error);
      }
    });
  });
  child.stdin.end(JSON.stringify({ ...request, parentPid: process.pid }));
  return result;
}

function createWindowsProvidedPaste() {
  let active;
  const requireActive = (token) => {
    if (!active || active.token !== token)
      throw new Error("Windows 剪贴板操作已结束或不属于当前事务");
    return active;
  };
  return {
    // 只限制本地回退实现；新版原生粘贴的格式能力不受此标记影响。
    tcodeTextOnly: true,
    async begin(text, format) {
      if (active) return { ok: false, error: "pasteboard_busy" };
      const bridge = startBridge(["--clipboard", String(process.pid)]);
      active = { ...bridge, token: String(bridge.child.pid) };
      try {
        const result = await bridge.command("begin", { text, format });
        if (!result.ok) {
          bridge.child.stdin.end();
          await bridge.exited;
          active = undefined;
          return result;
        }
        return { ok: true, token: active.token };
      } catch (error) {
        bridge.child.stdin.end();
        await bridge.exited;
        active = undefined;
        throw error;
      }
    },
    async markDispatched(token) {
      return await requireActive(token).command("mark");
    },
    async awaitRead(token) {
      return await requireActive(token).command("await");
    },
    async finish(token) {
      const bridge = requireActive(token);
      try {
        const result = await bridge.command("finish");
        if (!result.ok) throw new Error("Windows 剪贴板恢复失败");
        return result;
      } finally {
        bridge.child.stdin.end();
        await bridge.exited;
        active = undefined;
      }
    },
  };
}

module.exports = { selectWindowsText, createWindowsProvidedPaste };
