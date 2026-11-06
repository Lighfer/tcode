import { access } from "node:fs/promises";
import { delimiter, join } from "node:path";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";

const windows = process.platform === "win32";
const directories = (process.env.PATH ?? "").split(delimiter);
async function find(names) {
  for (const directory of directories) {
    if (!directory || /Microsoft[\\/]WindowsApps/iu.test(directory)) continue;
    for (const name of names) {
      const path = join(directory, windows ? `${name}.exe` : name);
      try {
        await access(path);
        return path;
      } catch {
        /* 缺失路径继续查询本机，不访问网络。 */
      }
    }
  }
  return null;
}
const python = await find(windows ? ["python", "python3"] : ["python3", "python"]);
const modules = [
  "docx",
  "pptx",
  "openpyxl",
  "reportlab",
  "pypdf",
  "pdfplumber",
  "pikepdf",
  "PIL",
  "lxml",
  "fitz",
  "defusedxml",
];
let pythonModules = Object.fromEntries(modules.map((name) => [name, false]));
if (python) {
  const result = spawnSync(
    python,
    [
      "-c",
      `import importlib.util,json; print(json.dumps({n:importlib.util.find_spec(n) is not None for n in ${JSON.stringify(modules)}}))`,
    ],
    { encoding: "utf8", timeout: 4000, windowsHide: true },
  );
  try {
    if (result.status === 0) pythonModules = JSON.parse(result.stdout.trim());
  } catch {
    /* 检查失败仅报告缺项。 */
  }
}
const require = createRequire(import.meta.url);
// 生产脚本可能在用户项目生成；先识别该项目已有依赖，再沿插件/显式NODE_PATH解析。
const projectRequire = createRequire(join(process.cwd(), "package.json"));
const nodeModules = Object.fromEntries(
  ["docx", "pptxgenjs", "image-size", "playwright", "pdf-lib", "katex", "mermaid"].map((name) => {
    try {
      try {
        projectRequire.resolve(name);
      } catch {
        require.resolve(name);
      }
      return [name, true];
    } catch {
      return [name, false];
    }
  }),
);
const office = await find(["soffice"]);
const pdftoppm = await find(["pdftoppm"]);
const allCapabilities = {
  // 正式新建路由固定使用docx-js；python-docx只能说明可选Python操作存在，不能替代该入口。
  word: nodeModules.docx,
  wordCommentsAndTrackedEdits: pythonModules.defusedxml,
  pdf: pythonModules.reportlab && pythonModules.pypdf,
  presentation: nodeModules.pptxgenjs || pythonModules.pptx,
  spreadsheet: pythonModules.openpyxl,
  officeRenderAndRecalculate: Boolean(office),
  pdfPageImages: Boolean(pdftoppm) || pythonModules.fitz,
};
// 单格式插件只检查自己的生产路径，不把其它办公格式变成前置条件。
const required = [
  "word",
  "wordCommentsAndTrackedEdits",
  "officeRenderAndRecalculate",
  "pdfPageImages",
];
const capabilities = Object.fromEntries(required.map((name) => [name, allCapabilities[name]]));
console.log(
  JSON.stringify(
    {
      policy: "只检查本地依赖，不自动下载或安装",
      python,
      pythonModules,
      nodeModules,
      office,
      pdftoppm,
      capabilities,
      missing: Object.entries(capabilities)
        .filter(([, available]) => !available)
        .map(([name]) => name),
    },
    null,
    2,
  ),
);
if (!Object.values(capabilities).every(Boolean)) process.exitCode = 1;
