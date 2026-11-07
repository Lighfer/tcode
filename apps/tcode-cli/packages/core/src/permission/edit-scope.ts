// ============================================================
// Edit scope - 「写入目标是否都在工作区或附加目录内」的判定
// ============================================================
//
// “帮我批准”（edit 模式）只对工作区内的文件编辑免确认。这条判定是该免确认的唯一闸门，
// 因此拆成独立模块：PermissionService 用纯字符串判断（同一输入在任何机器上结论一致），
// 执行器在此基础上再用真实路径复核符号链接与目录联接，且只能把放行降为询问。
//
// 路径解析方式与 tool/path-policy.ts 的 resolveWorkspacePath 保持一致：绝对路径只规范化，
// 相对路径以当前工作目录为准。刻意不做 Git Bash 风格 `/c/...` 的盘符转换：工具实际不会转换，
// 转换后判在范围内、实际写到别处才是不安全方向；不转换时这类路径落在范围外，回到确认。

import { realpath } from "node:fs/promises";
import { platform as currentPlatform } from "node:process";
import { parseStructuredPatch } from "../tool/patch-parser.js";
import { getToolPathApi, type ToolPathApi } from "../tool/path-normalization.js";

/** 判定写入范围所需的会话事实；`platform` 仅用于测试按目标平台的路径语法验证。 */
interface EditScopeSubject {
  toolName: string;
  input: unknown;
  /** 会话当前工作目录，相对路径以它为准。 */
  workingDirectory?: string;
  /** 会话工作区根目录；缺席时退回工作目录。 */
  workspaceRoot?: string;
  /** 会话附加目录，与工作区根目录同属放行范围。 */
  additionalDirectories?: readonly string[];
  platform?: NodeJS.Platform;
}

/**
 * 取出这次编辑工具调用会写入的全部目标路径（原样，未规范化）。
 * `Write`/`Edit` 只有一个 `file_path`；`ApplyPatch` 包含补丁里每个文件及重命名目标。
 * 返回 undefined 表示无法确定目标（缺少路径、补丁无法解析、非编辑工具），调用方必须按“不放行”处理。
 */
export function collectEditTargetPaths(toolName: string, input: unknown): string[] | undefined {
  if (!input || typeof input !== "object") return undefined;
  const record = input as Record<string, unknown>;

  if (toolName === "Write" || toolName === "Edit") {
    const filePath = record.file_path;
    return typeof filePath === "string" && filePath.length > 0 ? [filePath] : undefined;
  }

  if (toolName === "ApplyPatch") {
    const patchText = record.patch_text;
    if (typeof patchText !== "string") return undefined;
    let sections: ReturnType<typeof parseStructuredPatch>;
    try {
      sections = parseStructuredPatch(patchText);
    } catch {
      // 补丁格式非法时无法确定写入目标，按“不放行”交回常规确认；具体格式错误由工具执行时报告。
      return undefined;
    }
    const paths = sections.flatMap((section) =>
      section.type === "update" && section.movePath
        ? [section.path, section.movePath]
        : [section.path],
    );
    return paths.length > 0 ? paths : undefined;
  }

  return undefined;
}

/** 所有写入目标按字符串判断都落在工作区根目录或附加目录内；任何一项无法确定都返回 false。 */
export function areEditTargetsWithinScope(subject: EditScopeSubject): boolean {
  const api = getToolPathApi(subject.platform ?? currentPlatform);
  const targets = collectEditTargetPaths(subject.toolName, subject.input);
  const roots = collectScopeRoots(subject, api);
  if (!targets || !roots || !subject.workingDirectory) return false;

  return targets.every((target) => {
    const resolved = resolveTarget(target, subject.workingDirectory!, api);
    return roots.some((root) => isWithinRoot(api, root, resolved));
  });
}

/**
 * 按真实路径复核写入目标：取最近一个已存在上级目录的真实路径（解析符号链接与目录联接），
 * 返回真实位置落在范围外的目标（原样路径）。字符串判断已拒绝的情况不重复处理，返回空数组。
 * 无法读取真实路径（权限不足、链接成环等）同样视为逃逸，不能当作安全。
 */
export async function findEditTargetsEscapingByLink(subject: EditScopeSubject): Promise<string[]> {
  const api = getToolPathApi(subject.platform ?? currentPlatform);
  const targets = collectEditTargetPaths(subject.toolName, subject.input);
  const roots = collectScopeRoots(subject, api);
  if (!targets || !roots || !subject.workingDirectory) return [];

  const realRoots = await Promise.all(
    roots.map(async (root) => (await resolveRealPath(root, api)) ?? root),
  );
  const escaped: string[] = [];
  for (const target of targets) {
    const resolved = resolveTarget(target, subject.workingDirectory, api);
    const real = await resolveRealPath(resolved, api);
    if (real === undefined || !realRoots.some((root) => isWithinRoot(api, root, real))) {
      escaped.push(target);
    }
  }
  return escaped;
}

function collectScopeRoots(subject: EditScopeSubject, api: ToolPathApi): string[] | undefined {
  const base = subject.workspaceRoot ? subject.workspaceRoot : subject.workingDirectory;
  if (!base || !api.isAbsolute(base)) return undefined;

  const roots = [api.resolve(base)];
  for (const directory of subject.additionalDirectories ?? []) {
    if (directory.length === 0) continue;
    roots.push(api.isAbsolute(directory) ? api.normalize(directory) : api.resolve(base, directory));
  }
  return roots;
}

function resolveTarget(target: string, workingDirectory: string, api: ToolPathApi): string {
  return api.isAbsolute(target) ? api.normalize(target) : api.resolve(workingDirectory, target);
}

/**
 * `relative` 为空表示目标就是根目录本身；以 `..` 加分隔符开头或恰为 `..` 才是穿越，
 * 名为 `..foo` 的子项仍在根目录内；跨盘符或 UNC 时 `relative` 返回绝对路径，不在范围内。
 */
function isWithinRoot(api: ToolPathApi, root: string, target: string): boolean {
  const relativePath = api.relative(root, target);
  return (
    relativePath === "" ||
    (!api.isAbsolute(relativePath) &&
      relativePath !== ".." &&
      !relativePath.startsWith(`..${api.sep}`))
  );
}

/**
 * 解析目标的真实路径：目标尚不存在时，对最近一个已存在的上级目录取真实路径，再接回不存在的尾部。
 * 只有“路径不存在”才继续向上找；其他错误返回 undefined，由调用方保守处理。
 */
async function resolveRealPath(path: string, api: ToolPathApi): Promise<string | undefined> {
  const missingTail: string[] = [];
  let current = path;
  for (;;) {
    try {
      const real = await realpath(current);
      return missingTail.length === 0 ? real : api.join(real, ...missingTail.reverse());
    } catch (error) {
      if (!isPathMissing(error)) return undefined;
      const parent = api.dirname(current);
      if (parent === current) return undefined;
      missingTail.push(api.basename(current));
      current = parent;
    }
  }
}

function isPathMissing(error: unknown): boolean {
  const code = (error as NodeJS.ErrnoException | undefined)?.code;
  return code === "ENOENT" || code === "ENOTDIR";
}
