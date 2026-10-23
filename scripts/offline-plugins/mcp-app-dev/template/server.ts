import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { readFile } from "node:fs/promises";

// 示例只读取本机时间，使用标准 MCP 工具与页面资源；文件和长期状态应由实际服务端实现拥有。
const server = new McpServer({ name: "tcode-local-mcp-app", version: "1.0.0" });
const resourceUri = "ui://tcode-local-mcp-app/panel.html";
server.registerTool(
  "read_local_time",
  {
    description: "读取当前本地时间并打开示例页面。",
    inputSchema: {},
    annotations: { readOnlyHint: true, destructiveHint: false },
    _meta: { ui: { resourceUri } },
  },
  async () => ({ content: [{ type: "text", text: new Date().toISOString() }] }),
);
server.registerResource(
  "panel",
  resourceUri,
  { mimeType: "text/html;profile=mcp-app" },
  async (uri) => ({
    contents: [
      {
        uri: uri.href,
        mimeType: "text/html;profile=mcp-app",
        text: await readFile(new URL("panel.html", import.meta.url), "utf8"),
      },
    ],
  }),
);
await server.connect(new StdioServerTransport());
