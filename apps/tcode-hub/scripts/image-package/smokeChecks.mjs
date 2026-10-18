// 在 Hub 容器内执行的冒烟检查（镜像自带 Node 24，只用内置模块）。
// 用法：node smoke-checks.mjs before|after；重启容器前后各执行一次，任一检查失败则退出码为 1。
import { execFile } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { networkInterfaces } from "node:os";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const PORT = process.env.HUB_PORT ?? "51234";
// 首次启动要先把随包技能暂存到数据卷（实测约 10 秒，耗时主要在校验与解码而不在磁盘），
// 监听之前的请求会被拒绝；就绪等待必须明显长于这个耗时，否则首个检查会被误判失败。
const READY_POLL_MS = 500;
const READY_TIMEOUT_MS = 120_000;
const HUB_ENTRY = "/app/hub.mjs";
const STATIC_DIR = "/data/static";
const STATIC_CONTENT = "version: 0.0.0-smoke\n";
const CONFIG_KEY = "smokeProbe";
const CONFIG_VALUE = "persisted";
const ADMIN_TOKEN = process.env.HUB_ADMIN_TOKEN;
const ADMIN_UPLOAD_NAME = "smoke-admin-upload.bin";
const ADMIN_UPLOAD_CONTENT = "smoke-admin-upload\n";
const PRESET_STATE_FILE = "/data/smoke-preset.json";
const PRESET_KEY = "sk-smoke-only-0123456789";
const PRESET = {
  name: "冒烟模型",
  apiType: "openai-chat-completions",
  baseUrl: "http://127.0.0.1:9558/v1",
  modelIds: ["smoke-secondary", "smoke-primary"],
  defaultModelId: "smoke-primary",
  apiKey: PRESET_KEY,
};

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
  for (let attempt = 0; attempt < READY_TIMEOUT_MS / READY_POLL_MS; attempt += 1) {
    try {
      return await request(host, path);
    } catch (error) {
      lastError = error;
      await sleep(READY_POLL_MS);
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

async function checkProviderPresetRoundTrip() {
  const headers = { ...(await loginAdmin()), "content-type": "application/json" };
  const created = await request("127.0.0.1", "/admin/api/provider-presets", {
    method: "POST",
    headers,
    body: JSON.stringify(PRESET),
  });
  assert(created.status === 200, `登记状态码 ${created.status}`);
  const body = await created.json();
  const id = body?.data?.preset?.id;
  assert(id && body.data.preset.hasApiKey, "登记没有返回 ID 与 Key 状态");
  assert(!JSON.stringify(body).includes(PRESET_KEY), "管理响应泄露 Key");
  const target = `/admin/api/provider-presets/${id}`;
  for (const [apiKey, expected] of [
    [undefined, PRESET_KEY],
    [null, null],
    [PRESET_KEY, PRESET_KEY],
  ]) {
    const updated = await request("127.0.0.1", target, {
      method: "PUT",
      headers,
      body: JSON.stringify({ ...PRESET, name: "冒烟模型已修改", apiKey }),
    });
    assert(updated.status === 200, `修改状态码 ${updated.status}`);
    assert(!(await updated.text()).includes(PRESET_KEY), "管理修改响应泄露 Key");
    const client = await request("127.0.0.1", "/api/v1/client/provider-presets");
    assert(client.headers.get("cache-control") === "no-store", "客户端推荐配置允许缓存");
    const presets = (await client.json())?.data?.presets;
    assert(presets?.length === 1 && presets[0].apiKey === expected, "Key 保留、清除或设置语义异常");
    assert(presets[0].defaultModelId === PRESET.defaultModelId, "默认模型变化");
  }
  const listed = await request("127.0.0.1", "/admin/api/provider-presets", { headers });
  assert(!(await listed.text()).includes(PRESET_KEY), "管理列表泄露 Key");
  await writeFile(PRESET_STATE_FILE, JSON.stringify({ id, cookie: headers.cookie }));
}

async function checkProviderPresetAfterRestart() {
  const { id, cookie } = JSON.parse(await readFile(PRESET_STATE_FILE, "utf8"));
  const persisted = await request("127.0.0.1", "/admin/api/provider-presets", {
    headers: { cookie },
  });
  assert(persisted.status === 200, `重启后持久会话状态码 ${persisted.status}`);
  const client = await request("127.0.0.1", "/api/v1/client/provider-presets");
  const presets = (await client.json())?.data?.presets;
  assert(
    presets?.length === 1 && presets[0].id === id && presets[0].apiKey === PRESET_KEY,
    "重启后推荐配置丢失",
  );
  const removed = await request("127.0.0.1", `/admin/api/provider-presets/${id}`, {
    method: "DELETE",
    headers: { cookie, "x-hub-admin": "1" },
  });
  assert(removed.status === 200, `删除推荐配置状态码 ${removed.status}`);
  const empty = await (await request("127.0.0.1", "/api/v1/client/provider-presets")).json();
  assert(empty?.data?.presets?.length === 0, "删除后客户端仍返回推荐配置");
  const logout = await request("127.0.0.1", "/admin/api/session", {
    method: "DELETE",
    headers: { cookie, "x-hub-admin": "1" },
  });
  assert(logout.status === 200, `主动注销状态码 ${logout.status}`);
  const revoked = await request("127.0.0.1", "/admin/api/overview", { headers: { cookie } });
  assert(revoked.status === 401, `注销后的会话状态码 ${revoked.status}`);
  await loginAdmin();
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
    await mkdir(STATIC_DIR, { recursive: true });
    await writeFile(`${STATIC_DIR}/latest.yml`, STATIC_CONTENT);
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
  await check("推荐配置可登记，Key 保留/清除/设置且管理响应脱敏", checkProviderPresetRoundTrip);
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
  await check(
    "重启后推荐配置与会话持久化，原会话可删除且主动注销后失效",
    checkProviderPresetAfterRestart,
  );
}

const phase = process.argv[2];
if (phase === "before") await checksBeforeRestart();
else if (phase === "after") await checksAfterRestart();
else {
  console.error("用法: node smoke-checks.mjs before|after");
  failed = true;
}
process.exitCode = failed ? 1 : 0;
