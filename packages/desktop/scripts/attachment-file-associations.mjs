// 「用 TCode 打开」向系统登记的附件类型，打包配置和主进程共用这一份。
// 范围按输入框能识别、能预览的附件类型定（docs/desktop/open-file-with-tcode.md），
// 不登记代码文件等任意扩展名，避免挤进每种文件的「打开方式」列表。
export const ATTACHMENT_FILE_ASSOCIATION_GROUPS = [
  { name: "PDF", extensions: ["pdf"] },
  { name: "Image", extensions: ["png", "jpg", "jpeg", "gif", "webp", "svg"] },
  // mkv、avi 不登记：内置视频预览放不出来（实测显示「附件已无法预览」），登记了用户打开后看不了。
  { name: "Video", extensions: ["mp4", "m4v", "mov", "webm"] },
  { name: "Text", extensions: ["txt", "md", "json", "csv", "log"] },
  { name: "Office", extensions: ["docx", "xlsx", "xls", "xlsm", "pptx"] },
  // 右侧面板按文本预览的网页、配置和数据文件；代码文件（js、ts、py 等）按产品决定不登记。
  { name: "Data", extensions: ["html", "xml", "yaml", "yml", "toml", "ini", "conf", "sql"] },
];

const EXTENSIONS = new Set(ATTACHMENT_FILE_ASSOCIATION_GROUPS.flatMap((group) => group.extensions));
const ATTACHMENT_FILE_ASSOCIATION_MIME_TYPES = {
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  svg: "image/svg+xml",
  mp4: "video/mp4",
  m4v: "video/x-m4v",
  mov: "video/quicktime",
  webm: "video/webm",
  txt: "text/plain",
  md: "text/markdown",
  json: "application/json",
  csv: "text/csv",
  log: "text/plain",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  xls: "application/vnd.ms-excel",
  xlsm: "application/vnd.ms-excel.sheet.macroEnabled.12",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  html: "text/html",
  xml: "application/xml",
  yaml: "application/yaml",
  yml: "application/yaml",
  toml: "application/toml",
  ini: "text/plain",
  conf: "text/plain",
  sql: "application/sql",
};
for (const extension of EXTENSIONS) {
  if (!ATTACHMENT_FILE_ASSOCIATION_MIME_TYPES[extension]) {
    throw new Error(`Missing MIME type for attachment extension: ${extension}`);
  }
}

/**
 * electron-builder 的 fileAssociations：只登记为备选打开程序，不抢系统默认。
 * Linux 打包器按单扩展生成 glob 与 MimeType=，因此这里一项只带一个扩展名。
 */
export function buildAttachmentFileAssociations(productName) {
  return ATTACHMENT_FILE_ASSOCIATION_GROUPS.flatMap((group) =>
    group.extensions.map((extension) => ({
      ext: extension,
      mimeType: ATTACHMENT_FILE_ASSOCIATION_MIME_TYPES[extension],
      name: `${productName} ${group.name} (${extension.toUpperCase()})`,
      role: "Viewer",
      rank: "Alternate",
    })),
  );
}

function escapeNsisString(value) {
  return value.replaceAll("$", "$$").replaceAll('"', '$\\"');
}

/**
 * Windows 安装器只登记备选打开程序，不写 `.ext` 的默认值，避免抢占用户当前默认程序。
 * electron-builder 自带的 APP_ASSOCIATE 会写入扩展名默认值，所以 Windows 在 NSIS 中单独登记。
 */
export function buildWindowsAttachmentFileAssociationNsis(productName) {
  const escapedProductName = escapeNsisString(productName);
  const lines = ["; 由 scripts/attachment-file-associations.mjs 生成，勿手工编辑。"];
  lines.push("!macro TCodeRegisterAttachmentAssociations");
  for (const group of ATTACHMENT_FILE_ASSOCIATION_GROUPS) {
    for (const ext of group.extensions) {
      const legacyProgId = `${productName} ${group.name}`;
      lines.push(
        `  !insertmacro TCodeRegisterOneAttachment "${ext}" "TCode.${ext}.attachment" "${escapedProductName} ${group.name} (${ext.toUpperCase()})"`,
      );
      lines.push(`  ; 兼容旧版本：${legacyProgId}`);
    }
  }
  lines.push("!macroend");
  lines.push("!macro TCodeUnregisterAttachmentAssociations");
  for (const group of ATTACHMENT_FILE_ASSOCIATION_GROUPS) {
    for (const ext of group.extensions) {
      const legacyProgId = escapeNsisString(`${productName} ${group.name}`);
      lines.push(
        `  !insertmacro TCodeUnregisterOneAttachment "${ext}" "TCode.${ext}.attachment" "${legacyProgId}"`,
      );
    }
  }
  lines.push("!macroend");
  return `${lines.join("\n")}\n`;
}

export function hasAttachmentFileAssociationExtension(path) {
  const match = /\.([^./\\]+)$/u.exec(path);
  return Boolean(match && EXTENSIONS.has(match[1].toLowerCase()));
}
