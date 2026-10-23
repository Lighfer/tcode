import "./offline-network.mjs";
import { pathToFileURL } from "node:url";

// 使用普通 Node 入口加载连接限制，Windows 绝对路径不能直接作为 --import 的 URL。
// 服务仍获得原来的 argv、cwd 和 stdio，不另起进程、不改变工具协议。
const entry = process.argv[2];
if (!entry) throw new Error("未指定离线插件服务入口。");
// Host 已把远程身份注入 Agent；上游编辑器以此区分同路径的不同工作区，本地仍按路径回退。
// 旧环境里的 ZCODE 值不是当前 Host 的身份来源，不能优先于规范字段。
process.env.ZCODE_WORKSPACE_IDENTITY = process.env.TCODE_WORKSPACE_IDENTITY?.trim() || "";
process.argv.splice(1, 1);
await import(pathToFileURL(entry).href);
