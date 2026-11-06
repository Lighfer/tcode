import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import ts from "typescript";

/** 原版共享产物作为库加载，删除其两个执行入口，工具实现及依赖初始化保持原样。 */
export async function prepareOriginalRuntime(sourcePath, outputPath) {
  const original = await readFile(sourcePath, "utf8");
  if (
    createHash("sha256").update(original).digest("hex") !==
    "2ec51dbeea3449812d04499f1d0c6898346e432c8d94280d855459d29fae68b5"
  )
    throw new Error("原版 Computer Use 运行时来源哈希不符");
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
  // 同一请求携带真实Runtime实例，避免生命周期IPC晚到时隐藏另一代的原生动作。
  // 只扩展原三处上下文白名单，不改外层SDK或原生调用能力。
  for (const [before, after] of [
    [
      "    ...context.turnId ? { turn_id: context.turnId } : {},\n    ...context.trace?.traceId",
      "    ...context.turnId ? { turn_id: context.turnId } : {},\n    ...context.runtimeIncarnationId ? { runtime_incarnation_id: context.runtimeIncarnationId } : {},\n    ...context.trace?.traceId",
    ],
    [
      "  return { sessionId, turnId, ...actionTitle ? { actionTitle } : {} };",
      '  const runtimeIncarnationId = typeof record22.runtime_incarnation_id === "string" ? record22.runtime_incarnation_id.trim() : "";\n  return { sessionId, turnId, ...actionTitle ? { actionTitle } : {}, ...valid(runtimeIncarnationId) ? { runtimeIncarnationId } : {} };',
    ],
    [
      "        ...context.turnId ? { turn_id: context.turnId } : {},\n        ...context.actionTitle",
      "        ...context.turnId ? { turn_id: context.turnId } : {},\n        ...context.runtimeIncarnationId ? { runtime_incarnation_id: context.runtimeIncarnationId } : {},\n        ...context.actionTitle",
    ],
  ]) {
    if (code.split(before).length !== 2) throw new Error("原版Runtime上下文适配锚点不唯一");
    code = code.replace(before, after);
  }
  code +=
    "\n// TCode 库入口：保留原版实现，由已有 node_repl 宿主调用。\nexport { createComputerUseRuntime };\n";
  await mkdir(outputPath.substring(0, outputPath.lastIndexOf("/")), { recursive: true });
  await writeFile(outputPath, code);
  const record = {
    source: "ZCode 3.17.2 Windows x64",
    componentVersion: "0.6.5",
    sourceSha256: createHash("sha256").update(original).digest("hex"),
    outputSha256: createHash("sha256").update(code).digest("hex"),
    adaptations: [
      "删除原版 MCP main 和 Worker 的自动执行入口",
      "增加 createComputerUseRuntime 库导出",
      "三处原有上下文白名单透传真实runtimeIncarnationId，用于Windows光标派发归属",
    ],
  };
  await writeFile(
    join(outputPath.substring(0, outputPath.lastIndexOf("/")), "provenance.json"),
    JSON.stringify(record, null, 2) + "\n",
  );
  return record;
}
