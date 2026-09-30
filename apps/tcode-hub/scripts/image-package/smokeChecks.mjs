// 在 Hub 容器内执行的冒烟检查（镜像自带 Node 24，只用内置模块）。
// 用法：node smoke-checks.mjs before|after；重启容器前后各执行一次，任一检查失败则退出码为 1。
import { execFile } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { networkInterfaces } from "node:os";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const PORT = process.env.HUB_PORT ?? "51234";
const HUB_ENTRY = "/app/hub.mjs";
const STATIC_DIR = "/data/static";
const STATIC_CONTENT = "version: 0.0.0-smoke\n";
const CONFIG_KEY = "smokeProbe";
const CONFIG_VALUE = "persisted";

let failed = false;

async function check(name, task) {
  try {
    await task();
    console.log(`通过  ${name}`);
  } catch (error) {
    failed = true;
    console.log(`失败  ${name}: ${error instanceof Error ? error.message : error}`);
  }
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const request = (host, path) => fetch(`http://${host}:${PORT}${path}`);

async function requestWhenReady(host, path) {
  let lastError;
  for (let attempt = 0; attempt < 30; attempt += 1) {
    try {
      return await request(host, path);
    } catch (error) {
      lastError = error;
      await sleep(500);
    }
  }
  throw lastError;
}

async function readClientConfigs() {
  const body = await (await request("127.0.0.1", "/api/v1/client/configs")).json();
  return body?.data?.configs ?? {};
}

function nonLoopbackAddress() {
  return Object.values(networkInterfaces())
    .flat()
    .find((entry) => entry && entry.family === "IPv4" && !entry.internal)?.address;
}

async function checksBeforeRestart() {
  await check("经容器非回环地址访问 /healthz（HUB_HOST=0.0.0.0 生效）", async () => {
    const address = nonLoopbackAddress();
    assert(address, "容器没有非回环 IPv4 地址");
    const body = await (await requestWhenReady(address, "/healthz")).json();
    assert(
      body.status === "ok" && body.service === "tcode-hub",
      `响应异常: ${JSON.stringify(body)}`,
    );
  });

  await check("doctor 退出码为 0", async () => {
    await execFileAsync("node", [HUB_ENTRY, "doctor"]);
  });

  await check("静态目录中的 latest.yml 可取回且内容一致", async () => {
    mkdirSync(STATIC_DIR, { recursive: true });
    writeFileSync(`${STATIC_DIR}/latest.yml`, STATIC_CONTENT);
    const response = await request("127.0.0.1", "/latest.yml");
    assert(response.status === 200, `状态码 ${response.status}`);
    assert((await response.text()) === STATIC_CONTENT, "内容不一致");
  });

  await check("插件市场清单名称为 tcode-hub，客户端配置含 desktopContextPrompt", async () => {
    const marketplace = await (await request("127.0.0.1", "/marketplace/marketplace.json")).json();
    assert(marketplace.name === "tcode-hub", `市场名称为 ${marketplace.name}`);
    assert((await readClientConfigs()).desktopContextPrompt, "客户端配置缺少 desktopContextPrompt");
  });

  await check("分享落地页返回 HTML", async () => {
    const response = await request("127.0.0.1", "/cn/share/smoke");
    assert(response.status === 200, `状态码 ${response.status}`);
    assert(
      String(response.headers.get("content-type")).startsWith("text/html"),
      "内容类型不是 HTML",
    );
    assert(/<html/iu.test(await response.text()), "响应不含 <html");
  });

  await check("config set 写入后立即可见", async () => {
    await execFileAsync("node", [
      HUB_ENTRY,
      "config",
      "set",
      CONFIG_KEY,
      JSON.stringify(CONFIG_VALUE),
    ]);
    assert(
      (await readClientConfigs())[CONFIG_KEY] === CONFIG_VALUE,
      "写入的配置项未出现在客户端配置里",
    );
  });
}

async function checksAfterRestart() {
  await check("重启后配置项仍在（数据卷与 SQLite 持久化有效）", async () => {
    await requestWhenReady("127.0.0.1", "/healthz");
    assert((await readClientConfigs())[CONFIG_KEY] === CONFIG_VALUE, "重启后配置项丢失");
  });

  await check("重启后静态文件仍在", async () => {
    const response = await request("127.0.0.1", "/latest.yml");
    assert(
      response.status === 200 && (await response.text()) === STATIC_CONTENT,
      "静态文件丢失或内容变化",
    );
  });
}

const phase = process.argv[2];
if (phase === "before") await checksBeforeRestart();
else if (phase === "after") await checksAfterRestart();
else {
  console.error("用法: node smoke-checks.mjs before|after");
  failed = true;
}
process.exitCode = failed ? 1 : 0;
