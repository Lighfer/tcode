import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const REPO_ROOT = resolve(import.meta.dirname, "../../..");

/**
 * 契约测试要驱动客户端的真实实现，而 Hub 与这些包属于不同的工程边界，
 * 因此按仓库相对路径在运行时动态加载（由 tsx 转译），类型由各测试自行声明最小接口。
 */
export async function importRepoModule<T>(repoRelativePath: string): Promise<T> {
  return (await import(pathToFileURL(resolve(REPO_ROOT, repoRelativePath)).href)) as T;
}

/** 与客户端 ApiClient 同形的最小 fetch 适配。 */
export const fetchApiClient = {
  request: (input: string | URL, init?: RequestInit): Promise<Response> => fetch(input, init),
};
