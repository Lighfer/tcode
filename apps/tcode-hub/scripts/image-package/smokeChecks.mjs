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
const ADMIN_TOKEN = process.env.HUB_ADMIN_TOKEN;
const ADMIN_UPLOAD_NAME = "smoke-admin-upload.bin";
const ADMIN_UPLOAD_CONTENT = "smoke-admin-upload\n";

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

const request = (host, path, init) => fetch(`http://${host}:${PORT}${path}`, init);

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

/** 与管理页一致的登录流程：令牌换会话 Cookie，写请求再带上跨站防护头。 */
async function loginAdmin() {
  assert(ADMIN_TOKEN, "容器没有设置 HUB_ADMIN_TOKEN，无法检查管理台");
  const response = await request("127.0.0.1", "/admin/api/session", {
    method: "POST",
    headers: { "content-type": "application/json", "x-hub-admin": "1" },
    body: JSON.stringify({ token: ADMIN_TOKEN }),
  });
  assert(response.status === 200, `登录状态码 ${response.status}`);
  const cookie = response.headers
    .getSetCookie()
    .map((line) => line.split(";")[0])
    .join("; ");
  assert(cookie.startsWith("hub_admin_session="), "登录没有下发会话 Cookie");
  return { cookie, "x-hub-admin": "1" };
}

async function checkAdminPageServed() {
  const page = await requestWhenReady("127.0.0.1", "/admin");
  assert(page.status === 200, `状态码 ${page.status}`);
  assert(String(page.headers.get("content-type")).startsWith("text/html"), "内容类型不是 HTML");
  assert(
    String(page.headers.get("content-security-policy")).includes("default-src 'self'"),
    "缺少 default-src 'self' 内容安全策略",
  );
  const script = /src="(\/admin\/assets\/[^"]+\.js)"/u.exec(await page.text())?.[1];
  assert(script, "入口页没有引用脚本");
  const asset = await request("127.0.0.1", script);
  assert(asset.status === 200, `入口脚本状态码 ${asset.status}`);
  assert(String(asset.headers.get("content-type")).includes("javascript"), "入口脚本类型异常");
}

async function checkAdminUploadRoundTrip() {
  const headers = await loginAdmin();
  const target = `/admin/api/static/${ADMIN_UPLOAD_NAME}`;
  const upload = await request("127.0.0.1", target, {
    method: "PUT",
    headers,
    body: ADMIN_UPLOAD_CONTENT,
  });
  assert(upload.status === 200, `上传状态码 ${upload.status}`);
  const served = await request("127.0.0.1", `/${ADMIN_UPLOAD_NAME}`);
  assert(
    served.status === 200 && (await served.text()) === ADMIN_UPLOAD_CONTENT,
    "上传的文件不能从更新源取回",
  );
  const removal = await request("127.0.0.1", target, { method: "DELETE", headers });
  assert(removal.status === 200, `删除状态码 ${removal.status}`);
  const gone = await request("127.0.0.1", `/${ADMIN_UPLOAD_NAME}`);
  assert(gone.status === 404, `删除后仍可取回，状态码 ${gone.status}`);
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

  await check("管理页可访问：HTML、内容安全策略与入口脚本", checkAdminPageServed);

  await check("未登录访问管理接口返回 401", async () => {
    const response = await request("127.0.0.1", "/admin/api/overview");
    assert(response.status === 401, `状态码 ${response.status}`);
  });

  await check("令牌登录后概览显示管理台已启用且管理页已部署", async () => {
    const { cookie } = await loginAdmin();
    const body = await (
      await request("127.0.0.1", "/admin/api/overview", { headers: { cookie } })
    ).json();
    assert(body?.data?.adminEnabled === true, "概览显示管理台未启用");
    assert(body?.data?.adminPageDeployed === true, "概览显示管理页未部署");
  });

  await check("经管理接口上传更新源文件后可取回，删除后消失", checkAdminUploadRoundTrip);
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

  await check("重启后管理页仍可访问，令牌仍可登录", async () => {
    await checkAdminPageServed();
    await loginAdmin();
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
