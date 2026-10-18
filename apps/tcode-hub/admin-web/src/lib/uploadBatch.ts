import { formatBytes } from "./format.js";
import { type UpdateFileKind, updateFileKind, updateUploadPath } from "./updateChoices.js";
import { checkUpdatePath, describeUpdatePathIssue } from "./updatePath.js";

/** 批量上传队列里的一个文件；`customPath` 为 null 表示目标路径由所选目录自动决定。 */
export interface QueueEntry {
  readonly id: string;
  readonly file: Pick<File, "name" | "size">;
  readonly customPath: string | null;
}

interface QueueOptions {
  /** 所选目标目录；空字符串表示更新源根目录。 */
  readonly directory: string;
  /** 选了「新建目录」但还没填名称：此时不能退回根目录，那里放着自动更新使用的版本索引。 */
  readonly awaitingDirectory: boolean;
  /** Hub 公布的单次上传上限；未取得时不做大小预检，最终由 Hub 裁决。 */
  readonly maxUploadBytes: number | undefined;
  /** 更新源里已有的文件路径，用来标出会被覆盖的文件。 */
  readonly existingPaths: ReadonlySet<string>;
}

export interface QueueRow {
  readonly id: string;
  readonly name: string;
  readonly size: number;
  readonly kind: UpdateFileKind;
  readonly path: string;
  readonly edited: boolean;
  /** 预检发现的问题；非空时整个队列不能开始上传。 */
  readonly issue: string | null;
  /** 目标已存在且不是版本索引：需要在开始前让管理员确认。 */
  readonly overwrite: boolean;
}

/**
 * 发版文件的上传顺序：版本索引（latest / preview）会被客户端读取并引用同批的安装包，
 * Hub 接收索引时也会校验引用的文件已存在，因此索引必须最后上传。
 */
const KIND_RANK: Readonly<Record<UpdateFileKind, number>> = {
  installer: 0,
  blockmap: 1,
  other: 2,
  metadata: 3,
};

/** 按「安装包 → 差分文件 → 其他 → 版本索引」排序，同类保持选择顺序；不修改传入数组。 */
export function orderQueue<T extends Pick<QueueEntry, "file">>(entries: readonly T[]): T[] {
  return entries.toSorted(
    (left, right) =>
      KIND_RANK[updateFileKind(left.file.name)] - KIND_RANK[updateFileKind(right.file.name)],
  );
}

/** 版本索引固定落在根目录，其余文件放进所选目录；手动改过路径的文件不再跟随目录。 */
function resolvePath(entry: QueueEntry, options: QueueOptions): string {
  if (entry.customPath !== null) return entry.customPath;
  if (updateFileKind(entry.file.name) === "metadata") return entry.file.name;
  return options.awaitingDirectory ? "" : updateUploadPath(options.directory, entry.file.name);
}

function findIssue(
  entry: QueueEntry,
  path: string,
  pathCount: number,
  options: QueueOptions,
): string | null {
  if (path === "") {
    return entry.customPath === null && options.awaitingDirectory
      ? "请先填写新目录名称"
      : describeUpdatePathIssue("empty");
  }
  const { size } = entry.file;
  if (size === 0) return "文件为空";
  if (options.maxUploadBytes !== undefined && size > options.maxUploadBytes) {
    return `文件 ${formatBytes(size)} 超过 Hub 的单次上传上限 ${formatBytes(options.maxUploadBytes)}`;
  }
  const pathIssue = checkUpdatePath(path);
  if (pathIssue !== null) return describeUpdatePathIssue(pathIssue);
  return pathCount > 1 ? "队列中有多个文件使用同一目标路径" : null;
}

/** 由队列条目计算每行的目标路径、用途、预检问题与覆盖标记。 */
export function buildQueueRows(entries: readonly QueueEntry[], options: QueueOptions): QueueRow[] {
  const paths = entries.map((entry) => resolvePath(entry, options));
  const pathCounts = new Map<string, number>();
  for (const path of paths) pathCounts.set(path, (pathCounts.get(path) ?? 0) + 1);
  return entries.map((entry, index) => {
    const path = paths[index] ?? "";
    const kind = updateFileKind(path || entry.file.name);
    return {
      id: entry.id,
      name: entry.file.name,
      size: entry.file.size,
      kind,
      path,
      edited: entry.customPath !== null,
      issue: findIssue(entry, path, pathCounts.get(path) ?? 0, options),
      overwrite: path !== "" && kind !== "metadata" && options.existingPaths.has(path),
    };
  });
}

interface UploadQueueHooks<Result> {
  onStart(id: string): void;
  onProgress(id: string, fraction: number): void;
  onDone(id: string, result: Result): void;
  onFail(id: string, error: unknown): void;
}

/**
 * 串行上传：每个文件传完才开始下一个；某个文件失败即停止，后面的文件不发出。
 * 调用方用剩余未成功的文件再次调用即可从失败处继续。
 */
export async function runUploadQueue<Item extends { readonly id: string }, Result>(
  items: readonly Item[],
  send: (item: Item, onProgress: (fraction: number) => void) => Promise<Result>,
  hooks: UploadQueueHooks<Result>,
): Promise<"completed" | "stopped"> {
  for (const item of items) {
    hooks.onStart(item.id);
    try {
      const result = await send(item, (fraction) => hooks.onProgress(item.id, fraction));
      hooks.onDone(item.id, result);
    } catch (error) {
      hooks.onFail(item.id, error);
      return "stopped";
    }
  }
  return "completed";
}
