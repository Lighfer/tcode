import { App, applyDocumentTheme, applyHostStyleVariables } from "@modelcontextprotocol/ext-apps";

// 页面只创建一个连接，先注册回调再握手，避免遗漏宿主发来的初始结果与主题。
const app = new App({ name: "tcode-local-mcp-app", version: "1.0.0" }, {});
const result = document.getElementById("result")!;
const button = document.getElementById("refresh") as HTMLButtonElement;
app.ontoolresult = (value) => {
  result.textContent = JSON.stringify(value, null, 2);
};
function updateTheme() {
  const context = app.getHostContext();
  if (context?.theme) applyDocumentTheme(context.theme);
  if (context?.styles?.variables) applyHostStyleVariables(context.styles.variables);
}
app.onhostcontextchanged = updateTheme;
button.addEventListener("click", async () => {
  button.disabled = true;
  try {
    result.textContent = JSON.stringify(
      await app.callServerTool({ name: "read_local_time", arguments: {} }),
      null,
      2,
    );
  } catch (error) {
    result.textContent = `读取失败：${error instanceof Error ? error.message : String(error)}`;
  } finally {
    button.disabled = false;
  }
});
// 构建模板使用自包含 IIFE；异步连接放进明确的入口函数，兼容该输出形式。
async function connect() {
  await app.connect();
  updateTheme();
  button.disabled = false;
  result.textContent = "离线连接成功，可以读取本地时间。";
}
void connect().catch((error) => {
  result.textContent = `连接失败：${error instanceof Error ? error.message : String(error)}`;
});
