import { mkdir, realpath } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";

const initializing = new Map<string, Promise<void>>();
const keysByInput = new Map<string, string>();
const inputKey = (path: string) =>
  process.platform === "win32" ? resolve(path).toLowerCase() : resolve(path);

/** 只在打开连接前解析文件系统；普通业务等待复用该连接已确定的路径键。 */
async function databaseKey(path: string): Promise<string> {
  await mkdir(dirname(path), { recursive: true });
  let actual: string;
  try {
    actual = await realpath(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    actual = join(await realpath(dirname(path)), basename(path));
  }
  const key = inputKey(actual);
  keysByInput.set(inputKey(path), key);
  return key;
}

/**
 * 外层准入覆盖原表升级、维护及项目备份的整个异步生命周期。
 * 它与项目迁移运行器的内部锁分开，避免持库入口等待自己已经持有的迁移队列。
 */
export async function initializeTasksDatabase(
  path: string,
  initialize: () => Promise<void>,
): Promise<void> {
  if (path === ":memory:") return initialize();
  const key = await databaseKey(path);
  const previous = initializing.get(key);
  const flight = (async () => {
    if (previous) await previous.catch(() => undefined);
    await initialize();
  })();
  initializing.set(key, flight);
  // 只有成功才释放；失败记录阻止旧连接绕过迁移，下一次初始化可有序接替重试。
  await flight;
  if (initializing.get(key) === flight) initializing.delete(key);
}

/** 已打开的旧连接也必须让出事件循环，不能以同步 busy_timeout 挡住异步备份。 */
export async function waitForTasksDatabaseInitialization(path: string): Promise<void> {
  if (path === ":memory:") return;
  const key = keysByInput.get(inputKey(path));
  const pending = key ? initializing.get(key) : undefined;
  if (pending) await pending;
}
