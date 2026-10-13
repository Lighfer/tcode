import { readFile } from "node:fs/promises";

/** Hub 自身版本是镜像、包名与构建版本的唯一来源。 */
export async function readHubVersion(packagePath = new URL("../../package.json", import.meta.url)) {
  const { version } = JSON.parse(await readFile(packagePath, "utf8"));
  if (typeof version !== "string" || !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?$/u.test(version))
    throw new Error("Hub package.json 的 version 不能用作镜像标签");
  return version;
}
