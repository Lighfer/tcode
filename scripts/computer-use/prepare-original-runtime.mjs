import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import ts from "typescript";

/** 原版共享产物作为库加载，删除其两个执行入口，工具实现及依赖初始化保持原样。 */
export async function prepareOriginalRuntime(sourcePath, outputPath) {
  const original = await readFile(sourcePath, "utf8");
  const source = ts.createSourceFile(
    sourcePath,
    original,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.JS,
  );
  const removals = source.statements.filter(
    (statement) =>
      ts.isIfStatement(statement) &&
      /isWorkerCallData\(workerData\)|isDirectMcpEntrypoint\(import\.meta\.url/.test(
        statement.expression.getText(source),
      ),
  );
  if (removals.length !== 2 || !original.includes("function createComputerUseRuntime(options)"))
    throw new Error("原版共享运行时结构与基准不符");
  let code = original;
  for (const statement of [...removals].reverse())
    code = code.slice(0, statement.getFullStart()) + code.slice(statement.end);
  code +=
    "\n// TCode 库入口：保留原版实现，由已有 node_repl 宿主调用。\nexport { createComputerUseRuntime };\n";
  await mkdir(outputPath.substring(0, outputPath.lastIndexOf("/")), { recursive: true });
  await writeFile(outputPath, code);
  const record = {
    source: "ZCode 3.14.5 Windows x64",
    componentVersion: "0.6.3",
    sourceSha256: createHash("sha256").update(original).digest("hex"),
    outputSha256: createHash("sha256").update(code).digest("hex"),
    adaptations: [
      "删除原版 MCP main 和 Worker 的自动执行入口",
      "增加 createComputerUseRuntime 库导出",
    ],
  };
  await writeFile(
    join(outputPath.substring(0, outputPath.lastIndexOf("/")), "provenance.json"),
    JSON.stringify(record, null, 2) + "\n",
  );
  return record;
}
