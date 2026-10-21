import { createHash } from "node:crypto";
import { basename, resolve } from "node:path";

/** 三种扩展能力共用解析结果，目录限定名不是项目身份，也不改变磁盘上的名称。 */
export function resolveAdditionalDirectoryNamespaces(
  workingDirectory: string,
  additionalDirectories: readonly string[] = [],
): Array<{ directory: string; namespace: string }> {
  // Windows 文件路径不区分大小写；POSIX 目录保留大小写语义，不能把不同文件合并。
  const pathKey = (path: string) => (process.platform === "win32" ? path.toLowerCase() : path);
  const primaryKey = pathKey(resolve(workingDirectory));
  const directories = new Map<string, string>();
  for (const input of additionalDirectories) {
    const directory = resolve(input);
    const key = pathKey(directory);
    if (key !== primaryKey && !directories.has(key)) directories.set(key, directory);
  }
  const entries = [...directories].map(([key, directory]) => ({
    directory,
    // 命令解析以空白分词；保留可读目录名，同时使所有限定名都是一个完整的词。
    base: basename(directory).trim().replace(/\s+/gu, "-") || "root",
    hash: createHash("sha256").update(key).digest("hex"),
    suffixLength: 0,
  }));
  // 名称比较兼容命令的小写规则；路径哈希不依赖目录列表顺序或项目排序。
  // 也检查原名恰好等于另一目录“名称-后缀”的情况，不能只检查第一次重名。
  for (;;) {
    const names = entries.map((entry) =>
      entry.suffixLength ? `${entry.base}-${entry.hash.slice(0, entry.suffixLength)}` : entry.base,
    );
    const collisions = new Map<string, number[]>();
    names.forEach((name, index) => {
      const key = name.toLowerCase();
      const group = collisions.get(key) ?? [];
      group.push(index);
      collisions.set(key, group);
    });
    const repeated = [...collisions.values()].filter((group) => group.length > 1).flat();
    if (!repeated.length)
      return entries.map((entry, index) => ({
        directory: entry.directory,
        namespace: names[index]!,
      }));
    for (const index of repeated) {
      const entry = entries[index]!;
      if (entry.suffixLength >= entry.hash.length)
        throw new Error("附加目录的命令前缀无法唯一确定");
      entry.suffixLength = entry.suffixLength ? entry.suffixLength + 4 : 8;
    }
  }
}
