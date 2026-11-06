import JSZip from "jszip";
import { XMLBuilder, XMLParser, XMLValidator } from "fast-xml-parser";
import { OfficeError } from "#office/contract.ts";
import type { Package } from "#office/adapters/parse/ooxml.ts";

const DRAWING_NAMESPACE = "http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing";
const DRAWING_PART = /^xl\/drawings\/[^/]+\.xml$/;
type XmlNode = Record<string, unknown>;
type Attributes = Record<string, string>;

function elementName(node: XmlNode): string | undefined {
  return Object.keys(node).find(
    (key) => key !== ":@" && !key.startsWith("#") && !key.startsWith("?"),
  );
}

function bindings(attributes: Attributes, inherited: ReadonlyMap<string, string>) {
  const result = new Map(inherited);
  for (const [name, value] of Object.entries(attributes)) {
    if (name === "xmlns") result.set("", value);
    else if (name.startsWith("xmlns:")) result.set(name.slice(6), value);
  }
  return result;
}

/** 只重命名同一URI的元素；属性QName、文本和其它命名空间保持原含义。 */
function normaliseDrawing(xml: string, label: string): string | undefined {
  if (XMLValidator.validate(xml) !== true)
    throw new OfficeError("corrupt_file", `${label} 的绘图 XML 无效。`);
  const parser = new XMLParser({
    preserveOrder: true,
    ignoreAttributes: false,
    attributeNamePrefix: "",
    processEntities: false,
    htmlEntities: false,
    trimValues: false,
    parseTagValue: false,
    parseAttributeValue: false,
    commentPropName: "#comment",
  });
  const nodes = parser.parse(xml) as XmlNode[];
  let changed = false;

  function visit(children: XmlNode[], inherited: ReadonlyMap<string, string>, root = false) {
    for (const node of children) {
      const name = elementName(node);
      if (!name) continue;
      const attributes = (node[":@"] ?? {}) as Attributes;
      const namespaces = bindings(attributes, inherited);
      const separator = name.indexOf(":");
      const prefix = separator < 0 ? "" : name.slice(0, separator);
      const localName = separator < 0 ? name : name.slice(separator + 1);
      let canonical = name;
      if (namespaces.get(prefix) === DRAWING_NAMESPACE) {
        canonical = `xdr:${localName}`;
        if (canonical !== name) {
          // 不能覆盖有效的其它URI绑定，避免把合法扩展节点改成另一种元素。
          const existing = namespaces.get("xdr");
          if (existing !== undefined && existing !== DRAWING_NAMESPACE)
            throw new OfficeError("unsupported_type", `${label} 的 xdr 前缀已绑定到其他命名空间，无法读取此绘图。`);
          node[canonical] = node[name];
          delete node[name];
          changed = true;
        }
        if (root && attributes["xmlns:xdr"] !== DRAWING_NAMESPACE) {
          node[":@"] = { ...attributes, "xmlns:xdr": DRAWING_NAMESPACE };
          namespaces.set("xdr", DRAWING_NAMESPACE);
        }
      }
      if (Array.isArray(node[canonical])) visit(node[canonical] as XmlNode[], namespaces);
    }
  }

  visit(nodes, new Map(), true);
  if (!changed) return undefined;
  return new XMLBuilder({
    preserveOrder: true,
    ignoreAttributes: false,
    attributeNamePrefix: "",
    processEntities: false,
    commentPropName: "#comment",
  }).build(nodes) as string;
}

/**
 * 为ExcelJS构造解析内存输入；调用方须先用openPackage检查同一bytes的展开尺寸。
 * 原bytes及Package只读，未变时返回原对象；图表、图片、关系与Viewer载荷均不删改。
 */
export async function prepareXlsxParserInput(
  bytes: Uint8Array,
  checkedPackage: Package,
  label: string,
): Promise<Uint8Array> {
  const replacements = new Map<string, string>();
  for (const path of checkedPackage.paths()) {
    if (!DRAWING_PART.test(path)) continue;
    const xml = await checkedPackage.text(path);
    if (xml === null) throw new OfficeError("corrupt_file", `${label} 缺少绘图部件。`);
    const normalised = normaliseDrawing(xml, label);
    if (normalised !== undefined) replacements.set(path, normalised);
  }
  if (!replacements.size) return bytes;

  // ExcelJS按固定xdr前缀识别drawing；只改其解析副本，DocumentOwner继续持有原文件字节。
  const zip = await JSZip.loadAsync(bytes);
  for (const [path, xml] of replacements) zip.file(path, xml, { createFolders: false });
  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
}
