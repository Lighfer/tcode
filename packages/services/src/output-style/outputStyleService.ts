import type { OutputStyle, OutputStyleConfig, OutputStyleSnapshot } from "@tcode/shared";
import type { IOutputStyleService } from "./outputStyle.js";
import type { ISettingService } from "../setting/setting.js";
import { Emitter } from "@tcode/rpc";
import {
  lstat,
  mkdir,
  readFile,
  readdir,
  realpath,
  rename,
  unlink,
  writeFile,
} from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { basename, join, relative, isAbsolute } from "node:path";
import { getAppConfigDir } from "../paths.js";
import { createServiceLogger } from "../logger/serviceLogger.js";

const logger = createServiceLogger("outputStyle");
const DEFAULT_OUTPUT_STYLE = "default";
const MAX_STYLE_BYTES = 128 * 1024;
const BUILT_IN_STYLE: OutputStyle = {
  id: DEFAULT_OUTPUT_STYLE,
  name: "Default",
  description: "使用默认响应风格",
  content: "",
  isBuiltIn: true,
  enabled: true,
};

/** 复用 ZCode 的 Markdown 名称、描述规则；空描述不能跨行读取正文。 */
function parseMarkdownStyle(
  content: string,
  filename?: string,
): { name: string; description: string } {
  const nameMatch = content.replace(/^\uFEFF/, "").match(/^name:[ \t]*(.*)$/m);
  const descMatch = content.match(/^description:[ \t]*(.*)$/m);
  let name = nameMatch?.[1]?.trim() ?? "";
  if (!name && filename) name = filename.replace(/\.md$/i, "");
  if (!name) name = "自定义风格";
  return { name, description: descMatch?.[1]?.trim() ?? "" };
}

function promptBody(content: string): string {
  return content
    .replace(/^\uFEFF/, "")
    .replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, "")
    .replace(/^name:[^\r\n]*\r?\ndescription:[^\r\n]*\r?\n\r?\n/, "")
    .trim();
}

function validateConfig(config: OutputStyleConfig): void {
  if (
    !config.name.trim() ||
    config.name.length > 160 ||
    /[\r\n]/.test(config.name) ||
    config.name.includes("\0")
  ) {
    throw new Error("风格名称不能为空、过长或包含换行");
  }
  if (
    config.description.length > 2048 ||
    /[\r\n]/.test(config.description) ||
    config.description.includes("\0")
  ) {
    throw new Error("风格说明过长或包含换行");
  }
  if (!config.content.trim() || Buffer.byteLength(config.content, "utf8") > MAX_STYLE_BYTES) {
    throw new Error("风格正文不能为空或超过 128 KiB");
  }
}

/** 显式导入仅只读普通文件；读取后的长度再次校验，避免检查之后文件增长。 */
export async function readOutputStyleFileForImport(
  path: string,
): Promise<{ content: string; filename: string }> {
  if (typeof path !== "string" || !isAbsolute(path))
    throw new Error("请选择响应风格文件的完整路径");
  const stat = await lstat(path);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size > MAX_STYLE_BYTES)
    throw new Error("请选择不超过 128 KiB 的普通 Markdown 文件");
  const content = await readFile(path, "utf8");
  if (Buffer.byteLength(content, "utf8") > MAX_STYLE_BYTES)
    throw new Error("响应风格文件超过 128 KiB");
  return { content, filename: basename(path) };
}

export function createOutputStyleService(options: {
  settingService: Pick<ISettingService, "get" | "update">;
  configRoot?: string;
}): IOutputStyleService {
  let writes: Promise<void> = Promise.resolve();
  const changes = new Emitter<void>();
  const serialize = <T>(operation: () => Promise<T>): Promise<T> => {
    const pending = writes.then(operation);
    writes = pending.then(
      () => undefined,
      () => undefined,
    );
    return pending;
  };
  const styleDirectory = async () => {
    const root = options.configRoot ?? getAppConfigDir();
    await mkdir(root, { recursive: true });
    const canonicalRoot = await realpath(root);
    const directory = join(canonicalRoot, "output-styles");
    await mkdir(directory, { recursive: true });
    const canonicalDirectory = await realpath(directory);
    const nested = relative(canonicalRoot, canonicalDirectory);
    if (nested.startsWith("..") || isAbsolute(nested) || nested !== "output-styles") {
      throw new Error("响应风格目录越出了 TCode 配置目录");
    }
    return canonicalDirectory;
  };
  const fileForId = async (id: string) => {
    if (!/^custom-[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/.test(id)) {
      throw new Error("自定义风格 ID 无效，内置风格不可修改");
    }
    const filename = join(await styleDirectory(), `${id.slice(7)}.md`);
    const stat = await lstat(filename).catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return null;
      throw error;
    });
    if (stat && (!stat.isFile() || stat.isSymbolicLink())) throw new Error("风格文件不是普通文件");
    return filename;
  };
  const writeStyle = async (id: string, config: OutputStyleConfig) => {
    validateConfig(config);
    const filename = await fileForId(id);
    const temporary = `${filename}.${randomUUID()}.tmp`;
    // 名称只作为内容，文件名使用独立 ID；写入失败不覆盖先前有效正文。
    try {
      await writeFile(
        temporary,
        `name: ${config.name.trim()}\ndescription: ${config.description.trim()}\n\n${config.content.trim()}\n`,
        { encoding: "utf8", flag: "wx" },
      );
      await rename(temporary, filename);
    } finally {
      await unlink(temporary).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== "ENOENT")
          logger.warn(undefined, "响应风格临时文件清理失败", { code: error.code });
      });
    }
  };
  const getActiveStyle = async () => ({
    styleId: (await options.settingService.get()).outputStyleId ?? DEFAULT_OUTPUT_STYLE,
  });
  const listStyles = async (): Promise<{ styles: OutputStyle[] }> => {
    const directory = await styleDirectory();
    const { styleId: active } = await getActiveStyle();
    const customStyles: OutputStyle[] = [];
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      if (!entry.isFile() || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}\.md$/.test(entry.name)) continue;
      const id = `custom-${entry.name.slice(0, -3)}`;
      const filename = await fileForId(id);
      const stat = await lstat(filename);
      if (stat.size > MAX_STYLE_BYTES + 4096) continue;
      const raw = await readFile(filename, "utf8");
      const metadata = parseMarkdownStyle(raw, entry.name);
      const content = promptBody(raw);
      if (!content) continue;
      customStyles.push({
        id,
        ...metadata,
        content,
        isBuiltIn: false,
        enabled: id === active,
        filePath: filename,
      });
    }
    customStyles.sort((a, b) => a.name.localeCompare(b.name));
    return {
      styles: [{ ...BUILT_IN_STYLE, enabled: active === DEFAULT_OUTPUT_STYLE }, ...customStyles],
    };
  };
  const resolveActiveStyle = async (): Promise<OutputStyleSnapshot | null> => {
    const { styleId } = await getActiveStyle();
    if (styleId === DEFAULT_OUTPUT_STYLE) return null;
    const style = (await listStyles()).styles.find((item) => item.id === styleId);
    if (!style) throw new Error("当前响应风格已失效，请重新选择后发送");
    return { styleId: style.id, name: style.name, prompt: style.content };
  };
  const mutate = (operation: () => Promise<void>) =>
    serialize(async () => {
      await operation();
      changes.fire();
    });
  const importContent = async (content: string, filename?: string) => {
    if (typeof content !== "string" || (filename !== undefined && typeof filename !== "string"))
      throw new Error("响应风格导入内容无效");
    if (Buffer.byteLength(content, "utf8") > MAX_STYLE_BYTES)
      throw new Error("响应风格文件超过 128 KiB");
    const metadata = parseMarkdownStyle(content, filename);
    await writeStyle(`custom-${randomUUID()}`, { ...metadata, content: promptBody(content) });
  };
  return {
    onDidChange: changes.event,
    listStyles: () => serialize(listStyles),
    getActiveStyle: () => serialize(getActiveStyle),
    // 修复依据：只等待此前写入不能阻止后续编辑越过读取；快照也必须进入同一串行入口。
    resolveActiveStyle: () => serialize(resolveActiveStyle),
    importStyle: ({ path }) =>
      mutate(async () => {
        const source = await readOutputStyleFileForImport(path);
        await importContent(source.content, source.filename);
      }),
    importStyleContent: ({ content, filename }) => mutate(() => importContent(content, filename)),
    getUserStylesDirectory: async () => ({ path: await styleDirectory() }),
    addStyle: ({ config }) => mutate(() => writeStyle(`custom-${randomUUID()}`, config)),
    updateStyle: ({ id, config }) =>
      mutate(async () => {
        const filename = await fileForId(id);
        await lstat(filename);
        await writeStyle(id, config);
      }),
    deleteStyle: ({ id }) =>
      mutate(async () => {
        const filename = await fileForId(id);
        const staged = `${filename}.delete-${randomUUID()}.tmp`;
        const active = (await getActiveStyle()).styleId === id;
        // 文件先移出列表；移动失败不改变选择，设置失败则恢复原文件，避免半次删除。
        await rename(filename, staged);
        try {
          if (active) await options.settingService.update({ outputStyleId: DEFAULT_OUTPUT_STYLE });
        } catch (error) {
          await rename(staged, filename);
          throw error;
        }
        await unlink(staged).catch((error: NodeJS.ErrnoException) => {
          logger.warn(undefined, "已删除响应风格的暂存清理失败", { code: error.code });
        });
      }),
    setActiveStyle: ({ styleId }) =>
      mutate(async () => {
        if (
          styleId !== DEFAULT_OUTPUT_STYLE &&
          !(await listStyles()).styles.some((style) => style.id === styleId)
        ) {
          throw new Error("响应风格不存在或没有有效正文");
        }
        await options.settingService.update({ outputStyleId: styleId });
      }),
  };
}
