import { createHash } from "node:crypto";

/** 仅适配已核实使用同一启动链的九个固定Craft输入，不扩大到其它页面。 */
export const CRAFT_INITIALIZATION_NAMES = Object.freeze([
  "photocraft",
  "vectorcraft",
  "pdfcraft",
  "designcraft",
  "wordcraft",
  "gridcraft",
  "deckcraft",
  "cadcraft",
  "soundcraft",
]);
const digest = (value) => createHash("sha256").update(value).digest("hex");

/**
 * 只隔离画布就绪后的文件恢复失败；原SDK/WASM失败、权限、token与自动化循环不变。
 * 错误来源标记属于当前Page的显示状态，不能清除后来发生的自动化连接错误。
 */
export function adaptCraftInitialization(name, source) {
  if (!CRAFT_INITIALIZATION_NAMES.includes(name))
    throw new Error(`该插件没有已核实的Craft初始化适配：${name}`);
  if (source.includes("tcodeRestoredFileError")) throw new Error("Craft页面已被初始化适配。");
  let output = source;
  const replacements = [
    [
      "async function yC(){",
      "/* 失效的历史文件不能阻止当前页面连接自动化；错误仍由原界面反馈。 */let tcodeRestoredFileError=null;async function yC(){",
    ],
    [
      ",await w_();return}",
      ",await w_().catch(e=>{tcodeRestoredFileError=e.message,Eo.error=e.message,en(e)});return}",
    ],
    [
      "Eo.openedFile=e.name,To(e.name)",
      "Eo.openedFile=e.name,tcodeRestoredFileError!==null&&Eo.error===tcodeRestoredFileError&&(Eo.error=null,tcodeRestoredFileError=null),To(e.name)",
    ],
    [
      "yC().then($C).catch(e=>{Eo.error=e.message,en(e)});",
      "yC().then($C).catch(e=>{tcodeRestoredFileError=null,Eo.error=e.message,en(e)});",
    ],
  ];
  for (const [before, after] of replacements) {
    if (output.split(before).length !== 2)
      throw new Error(`Craft初始化锚点不唯一或已变化：${name}`);
    output = output.replace(before, after);
  }
  return {
    html: output,
    provenance: {
      sourceBytes: Buffer.byteLength(source),
      sourceSha256: digest(source),
      adaptedBytes: Buffer.byteLength(output),
      adaptedSha256: digest(output),
      reason: "恢复文件错误与原自动化连接解耦；新文件成功仅清本来源陈旧错误",
      modifications: replacements.length,
    },
  };
}
