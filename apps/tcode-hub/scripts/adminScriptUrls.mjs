import ts from "typescript";

const pattern = /https?:\/\/[^\s"'`)\\]+/giu;
const existingPrefixes = ["http://www.w3.org/", "https://react.dev/errors/"];
const schemaUrls = new Set([
  "https://json-schema.org/draft/2020-12/schema",
  "http://json-schema.org/draft-07/schema#",
  "http://json-schema.org/draft-04/schema#",
]);

/** 地址数据必须具有可检查的解析语境，不能把整个新域名或任意模板列入白名单。 */
export function unknownAdminScriptUrls(script) {
  const source = ts.createSourceFile(
    "admin.js",
    script,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.JS,
  );
  const functions = new Map();
  const declarations = new Map();
  visit(source, (node) => {
    if (ts.isFunctionDeclaration(node) && node.name) add(functions, node.name.text, node);
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) {
      add(declarations, node.name.text, node);
      if (
        node.initializer &&
        (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer))
      )
        add(functions, node.name.text, node.initializer);
    }
  });
  const unknown = new Set();
  for (const match of script.matchAll(pattern)) {
    const url = match[0];
    if (existingPrefixes.some((prefix) => url.startsWith(prefix))) continue;
    const node = findLiteral(source, match.index);
    if (node && isSchemaData(node, url, declarations)) continue;
    if (node && isIpv6Parsing(node, functions)) continue;
    if (node && isProxyParsing(node)) continue;
    unknown.add(url);
  }
  return [...unknown];
}

function add(map, name, node) {
  const entries = map.get(name) ?? [];
  entries.push(node);
  map.set(name, entries);
}
function visit(node, callback) {
  callback(node);
  ts.forEachChild(node, (child) => visit(child, callback));
}
function findLiteral(node, position) {
  if (position < node.getStart() || position >= node.end) return null;
  if (
    ts.isStringLiteral(node) ||
    ts.isNoSubstitutionTemplateLiteral(node) ||
    ts.isTemplateExpression(node)
  )
    return node;
  let found = null;
  ts.forEachChild(node, (child) => {
    if (!found) found = findLiteral(child, position);
  });
  return found;
}
function scopeOf(node) {
  for (let current = node.parent; current; current = current.parent)
    if (ts.isFunctionLike(current) || ts.isSourceFile(current)) return current;
  return null;
}
function scoped(entries, node) {
  for (let scope = scopeOf(node); scope; scope = scopeOf(scope)) {
    const found = entries?.find((entry) => scopeOf(entry) === scope);
    if (found) return found;
  }
  return null;
}
function isSchemaValue(node, declarations, origin) {
  if (ts.isPropertyAccessExpression(node)) return node.name.text === "$schema";
  if (ts.isElementAccessExpression(node))
    return (
      node.argumentExpression &&
      (ts.isStringLiteral(node.argumentExpression) ||
        ts.isNoSubstitutionTemplateLiteral(node.argumentExpression)) &&
      node.argumentExpression.text === "$schema"
    );
  if (ts.isIdentifier(node)) {
    const declaration = scoped(declarations.get(node.text), origin);
    return Boolean(
      declaration?.initializer && isSchemaValue(declaration.initializer, declarations, declaration),
    );
  }
  return false;
}
function isSchemaData(node, url, declarations) {
  if (!schemaUrls.has(url) || ts.isTemplateExpression(node)) return false;
  const parent = node.parent;
  if (!ts.isBinaryExpression(parent)) return false;
  if (
    ![
      ts.SyntaxKind.EqualsToken,
      ts.SyntaxKind.EqualsEqualsEqualsToken,
      ts.SyntaxKind.EqualsEqualsToken,
      ts.SyntaxKind.ExclamationEqualsEqualsToken,
      ts.SyntaxKind.ExclamationEqualsToken,
    ].includes(parent.operatorToken.kind)
  )
    return false;
  return isSchemaValue(parent.left === node ? parent.right : parent.left, declarations, parent);
}
function hasUrlCheck(body, strict) {
  let seen = false;
  let invalid = false;
  visit(body, (node) => {
    if (ts.isNewExpression(node)) {
      const name = ts.isIdentifier(node.expression) ? node.expression.text : "";
      if (name === "URL") seen = true;
      else if (
        strict ||
        ["WebSocket", "XMLHttpRequest", "EventSource", "Worker", "SharedWorker", "Image"].includes(
          name,
        )
      )
        invalid = true;
    }
    if (!ts.isCallExpression(node)) return;
    const call = node.expression;
    if (
      ts.isPropertyAccessExpression(call) &&
      ts.isIdentifier(call.expression) &&
      call.expression.text === "URL" &&
      call.name.text === "canParse"
    ) {
      seen = true;
      return;
    }
    const name = ts.isIdentifier(call)
      ? call.text
      : ts.isPropertyAccessExpression(call)
        ? call.name.text
        : "";
    if (strict || ["fetch", "request", "send", "sendBeacon", "connect", "open"].includes(name))
      invalid = true;
  });
  return seen && !invalid;
}
function isIpv6Parsing(node, functions) {
  if (
    !ts.isTemplateExpression(node) ||
    node.head.text !== "http://[" ||
    node.templateSpans.length !== 1 ||
    node.templateSpans[0].literal.text !== "]" ||
    !ts.isIdentifier(node.templateSpans[0].expression)
  )
    return false;
  const parent = node.parent;
  if (!ts.isCallExpression(parent) || !ts.isIdentifier(parent.expression)) return false;
  const parser = scoped(functions.get(parent.expression.text), parent);
  return Boolean(parser?.body && hasUrlCheck(parser.body, true));
}
function isProxyParsing(node) {
  if (
    !ts.isTemplateExpression(node) ||
    node.head.text !== "http://" ||
    node.templateSpans.length !== 1 ||
    node.templateSpans[0].literal.text !== ""
  )
    return false;
  const expression = node.templateSpans[0].expression;
  if (!ts.isPropertyAccessExpression(expression) || expression.name.text !== "httpProxy")
    return false;
  const enclosing = scopeOf(node);
  return Boolean(
    enclosing &&
    !ts.isSourceFile(enclosing) &&
    enclosing.body &&
    hasUrlCheck(enclosing.body, false),
  );
}
