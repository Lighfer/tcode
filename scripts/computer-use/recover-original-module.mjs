// 从项目所有者提供的 ZCode 产物恢复指定公开符号及其依赖，不执行原版应用入口。
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import ts from "typescript";

/** 只恢复指定符号的静态依赖；来源版本用于溯源，不执行输入应用入口。 */
export async function recoverOriginalModule({ input, output, names, sourceVersion = "3.14.5" }) {
  if (!/^\d+\.\d+\.\d+$/.test(sourceVersion)) throw new Error("来源版本必须为三段式版本号");
  const path = resolve(input);
  const program = ts.createProgram([path], {
    allowJs: true,
    checkJs: false,
    noResolve: false,
    types: [],
    lib: [],
  });
  const checker = program.getTypeChecker();
  const source = program.getSourceFile(path);
  if (!source) throw new Error("无法读取原版模块");
  const files = program
    .getSourceFiles()
    .filter((file) => !file.isDeclarationFile && !file.fileName.includes("node_modules"));
  const labels = new Map();
  const initializers = new Map();
  const selected = new Map();
  const initializationCalls = new Map();
  const neededImports = new Map();
  const seenSymbols = new Set();
  const pending = [];

  function topStatement(node) {
    while (node.parent && !ts.isSourceFile(node.parent)) node = node.parent;
    return node;
  }
  function symbolFor(node) {
    let symbol = checker.getSymbolAtLocation(node);
    if (symbol?.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol);
    return symbol;
  }
  function visit(node, fn) {
    fn(node);
    ts.forEachChild(node, (child) => visit(child, fn));
  }

  for (const file of files) {
    visit(file, (node) => {
      // esbuild 的名称注记保留了原始函数名；它是恢复产物对应关系的依据。
      if (
        ts.isCallExpression(node) &&
        node.arguments.length === 2 &&
        ts.isStringLiteral(node.arguments[1])
      ) {
        const target = node.arguments[0];
        if (ts.isIdentifier(target)) {
          const symbol = symbolFor(target);
          if (symbol) labels.set(node.arguments[1].text, symbol);
        } else if (target.kind === ts.SyntaxKind.ThisKeyword) {
          let owner = node.parent;
          while (owner && !ts.isClassExpression(owner) && !ts.isClassDeclaration(owner))
            owner = owner.parent;
          const binding =
            owner && ts.isVariableDeclaration(owner.parent) ? owner.parent.name : owner?.name;
          const symbol = binding && symbolFor(binding);
          if (symbol) labels.set(node.arguments[1].text, symbol);
        }
      }
      // CLI 包采用惰性模块初始化。变量的初始化块必须与其声明一并恢复。
      if (
        ts.isBinaryExpression(node) &&
        node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
        ts.isIdentifier(node.left)
      ) {
        const symbol = symbolFor(node.left);
        const statement = topStatement(node);
        if (symbol && ts.isVariableStatement(statement)) {
          const declaration = statement.declarationList.declarations.find(
            (item) =>
              item.initializer &&
              ts.isCallExpression(item.initializer) &&
              item.initializer.arguments.some(
                (argument) => ts.isArrowFunction(argument) || ts.isFunctionExpression(argument),
              ),
          );
          if (declaration && ts.isIdentifier(declaration.name))
            initializers.set(symbol, declaration);
        }
      }
    });
  }

  function enqueueSymbol(symbol) {
    if (!symbol || seenSymbols.has(symbol)) return;
    seenSymbols.add(symbol);
    for (const declaration of symbol.declarations ?? []) {
      const file = declaration.getSourceFile();
      if (!files.includes(file)) continue;
      const statement = topStatement(declaration);
      // 属性符号也可能指向应用入口的赋值语句；只恢复模块声明，避免带入进程启动副作用。
      if (
        !ts.isVariableStatement(statement) &&
        !ts.isFunctionDeclaration(statement) &&
        !ts.isClassDeclaration(statement)
      )
        continue;
      if (!selected.has(file)) selected.set(file, new Set());
      if (!selected.get(file).has(statement)) {
        selected.get(file).add(statement);
        pending.push(statement);
      }
    }
    const initializer = initializers.get(symbol);
    if (initializer) {
      const file = initializer.getSourceFile();
      if (!initializationCalls.has(file)) initializationCalls.set(file, new Set());
      initializationCalls.get(file).add(initializer.name.getText(file));
      enqueueSymbol(symbolFor(initializer.name));
    }
  }

  const exports = [];
  for (const name of names) {
    const symbol =
      labels.get(name) ??
      checker.getSymbolsInScope(source, ts.SymbolFlags.Value).find((item) => item.name === name);
    if (!symbol) throw new Error(`原版模块缺少公开符号：${name}`);
    enqueueSymbol(symbol);
    exports.push({ name, symbol });
  }
  while (pending.length) {
    const statement = pending.pop();
    visit(statement, (node) => {
      if (!ts.isIdentifier(node)) return;
      const rawSymbol = checker.getSymbolAtLocation(node);
      if (rawSymbol?.flags & ts.SymbolFlags.Alias) {
        for (const declaration of rawSymbol.declarations ?? []) {
          const importStatement = topStatement(declaration);
          if (!ts.isImportDeclaration(importStatement)) continue;
          if (!neededImports.has(importStatement)) neededImports.set(importStatement, new Set());
          neededImports.get(importStatement).add(declaration);
        }
      }
      enqueueSymbol(symbolFor(node));
    });
  }

  const outDir = resolve(output);
  await mkdir(outDir, { recursive: true });
  const outputs = new Map(
    [...selected.keys()].map((file, index) => [
      file,
      `original-${index}-${basename(file.fileName).replace(/\.[^.]+$/, "")}.mjs`,
    ]),
  );
  const records = [];
  for (const [file, statements] of selected) {
    let code = `// 来源：ZCode ${sourceVersion}；仅恢复所需模块，未执行应用入口。\n`;
    if (file.fileName.endsWith(".cjs"))
      // 截图契约还会进入 CommonJS Agent 包；该格式的 import.meta.url 会被打包为空对象。
      // CommonJS 使用真实 __filename，ESM 保留原模块 URL，避免 createRequire 阻断启动。
      code +=
        'import { createRequire as originalCreateRequire } from "node:module";\nconst require = originalCreateRequire(typeof __filename === "string" ? __filename : import.meta.url);\n';
    for (const statement of file.statements) {
      if (ts.isImportDeclaration(statement)) {
        const needed = neededImports.get(statement);
        if (!needed) continue;
        const clause = statement.importClause;
        const bindings = clause?.namedBindings;
        const named =
          bindings && ts.isNamedImports(bindings)
            ? ts.factory.createNamedImports(
                bindings.elements.filter((element) => needed.has(element)),
              )
            : bindings;
        const filtered = ts.factory.updateImportDeclaration(
          statement,
          statement.modifiers,
          clause &&
            ts.factory.updateImportClause(
              clause,
              false,
              clause.name && needed.has(clause) ? clause.name : undefined,
              named,
            ),
          statement.moduleSpecifier,
          statement.attributes,
        );
        const importText = ts.createPrinter().printNode(ts.EmitHint.Unspecified, filtered, file);
        const module = statement.moduleSpecifier.text;
        if (module.startsWith(".")) {
          const target = program.getSourceFile(resolve(dirname(file.fileName), module));
          if (!target || !outputs.has(target)) throw new Error(`原版依赖未恢复：${module}`);
          code += importText.replace(module, `./${outputs.get(target)}`) + "\n";
        } else code += importText + "\n";
      } else if (statements.has(statement)) code += statement.getText(file) + "\n";
    }
    for (const call of initializationCalls.get(file) ?? []) code += `${call}();\n`;
    // 依赖文件只导出被引用的原始绑定；入口同时保留公共名称。
    const bindings = new Set();
    for (const statement of statements) {
      if (ts.isVariableStatement(statement))
        for (const declaration of statement.declarationList.declarations) {
          if (ts.isIdentifier(declaration.name)) bindings.add(declaration.name.text);
        }
      if (
        (ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement)) &&
        statement.name
      )
        bindings.add(statement.name.text);
    }
    const aliases = exports
      .filter((item) =>
        item.symbol.declarations?.some((declaration) => declaration.getSourceFile() === file),
      )
      .filter((item) => item.symbol.name !== item.name)
      .map((item) => `${item.symbol.name} as ${item.name}`);
    // 原版分块会将绑定重新命名为 a/b 等导出；消费者的 import 必须保留这些别名。
    for (const statement of file.statements) {
      if (
        !ts.isExportDeclaration(statement) ||
        !statement.exportClause ||
        !ts.isNamedExports(statement.exportClause) ||
        statement.moduleSpecifier
      )
        continue;
      for (const element of statement.exportClause.elements) {
        const local = (element.propertyName ?? element.name).text;
        if (bindings.has(local) && element.name.text !== local)
          aliases.push(`${local} as ${element.name.text}`);
      }
    }
    code += `export { ${[...new Set([...bindings, ...aliases])].join(", ")} };\n`;
    if (file === source)
      for (const item of exports) {
        const owner = item.symbol.declarations?.[0]?.getSourceFile();
        if (owner && owner !== source && outputs.has(owner))
          code += `export { ${item.name} } from "./${outputs.get(owner)}";\n`;
      }
    const name = outputs.get(file);
    await writeFile(join(outDir, name), code);
    const original = await readFile(file.fileName);
    records.push({
      source: file.fileName,
      sourceSha256: createHash("sha256").update(original).digest("hex"),
      output: name,
      sha256: createHash("sha256").update(code).digest("hex"),
    });
  }
  const entry = outputs.get(source);
  if (!entry) throw new Error("原版入口没有产生可恢复模块");
  await writeFile(
    join(outDir, "provenance.json"),
    JSON.stringify(
      { source: `ZCode ${sourceVersion}`, entry, exports: names, files: records },
      null,
      2,
    ),
  );
  return { entry: join(outDir, entry), records };
}
