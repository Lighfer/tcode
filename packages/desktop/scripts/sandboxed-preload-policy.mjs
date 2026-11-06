import { extractFile } from "@electron/asar";
import { normalize } from "node:path";
import ts from "typescript";

export const SANDBOXED_PRELOAD_ENTRIES = [
  "out/preload/index.cjs",
  "out/preload/resourceManager.cjs",
  "out/preload/pluginSandbox.cjs",
  "out/preload/cuaPermissionPanel.cjs",
  "out/preload/embeddedBrowserJavaScriptDialog.cjs",
  "out/preload/browserVideoRecorder.cjs",
];
const allowedModules = new Set(["electron", "electron/renderer", "electron/common"]);

/** 检查当前 CJS 产物的直接 require；字符串中的示例不算调用，真实启动仍须单独验收。 */
export function inspectSandboxedPreload(source, entry) {
  const ast = ts.createSourceFile(entry, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  if (ast.parseDiagnostics.length) throw new Error(`沙箱 preload 语法无效：${entry}`);
  const unsupported = new Set();
  let requireCalls = 0;
  function visit(node) {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === "require"
    ) {
      requireCalls++;
      const argument = node.arguments[0];
      const name = argument && ts.isStringLiteralLike(argument) ? argument.text : "<dynamic>";
      if (!allowedModules.has(name)) unsupported.add(name);
    }
    ts.forEachChild(node, visit);
  }
  visit(ast);
  if (unsupported.size)
    throw new Error(
      `沙箱 preload 含不支持的外部 require：${entry}: ${[...unsupported].join(", ")}`,
    );
  return { entry, requireCalls };
}

/** 从最终 afterPack 的实际 ASAR 检查六个入口，不读取工作区 preload 代替发行文件。 */
export function verifySandboxedPreloadsInAsar(asarPath) {
  return SANDBOXED_PRELOAD_ENTRIES.map((entry) =>
    inspectSandboxedPreload(extractFile(asarPath, normalize(entry)).toString("utf8"), entry),
  );
}
