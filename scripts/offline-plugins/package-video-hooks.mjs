import { createHash } from "node:crypto";
import { copyFile, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

/** Hook 使用轻量标准库入口；只有实际视频输入才加载经完整校验的媒体环境。 */
export async function adaptVideoHooks(root, sourceRoot) {
  const hooksFile = join(root, "hooks/hooks.json");
  const hooks = JSON.parse(await readFile(hooksFile, "utf8"));
  for (const groups of Object.values(hooks.hooks))
    for (const group of groups)
      for (const hook of group.hooks) {
        const match = /\/hooks\/([^" ]+\.py)/.exec(hook.command);
        if (!match) throw new Error("视频插件 Hook 来源发生变化，请重新核对");
        hook.type = "process";
        hook.command = "${TCODE_PLUGIN_ROOT}/runtime/python/python.exe";
        hook.args = [
          "-X",
          "utf8",
          "-B",
          "${TCODE_PLUGIN_ROOT}/scripts/bootstrap.py",
          "${TCODE_PLUGIN_ROOT}",
          "${TCODE_PLUGIN_DATA}",
          ...(match[1] === "env_check.py"
            ? ["hook-env"]
            : ["hook", `\${TCODE_PLUGIN_ROOT}/hooks/${match[1]}`]),
        ];
        hook.timeoutMs = 180_000;
        delete hook.timeout;
      }
  await writeFile(hooksFile, JSON.stringify(hooks, null, 2) + "\n");
  await copyFile(
    join(sourceRoot, "video/hook-paths.py"),
    join(root, "hooks/offline_hook_paths.py"),
  );
  const modifications = [];
  async function rewrite(name, original, changed) {
    await writeFile(join(root, "hooks", name), changed);
    const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
    modifications.push({
      file: `hooks/${name}`,
      originalSha256: hash(original),
      sha256: hash(changed),
    });
  }
  const video = await readFile(join(root, "hooks/check_video_input.py"), "utf8");
  if (!video.includes("for m in VIDEO_PATH_RE.finditer(prompt):"))
    throw new Error("视频路径提示的实现已变化");
  const videoChanged = video
    .replace(
      "from hook_common import read_stdin_json, project_dir",
      "from hook_common import read_stdin_json, project_dir\nfrom offline_hook_paths import local_videos",
    )
    .replace(/VIDEO_PATH_RE = re\.compile\([\s\S]*?\nMAX_VIDEOS =/, "MAX_VIDEOS =")
    .replace(
      /    for m in VIDEO_PATH_RE\.finditer\(prompt\):[\s\S]*?        seen\.add\(p\)/,
      "    for p in local_videos(prompt, proj):\n        seen.add(p)",
    )
    .replace(
      '# 排除引号/括号/常见中英文标点, 避免 "a.mp4,b.mp4" 被贪婪匹配成一个假路径',
      "# 相邻模块统一识别本地路径，保留 Windows 盘符及引号中的空格。",
    );
  if (videoChanged.includes("VIDEO_PATH_RE")) throw new Error("视频路径提示未完成适配");
  await rewrite("check_video_input.py", video, videoChanged);
  const url = await readFile(join(root, "hooks/check_url_input.py"), "utf8");
  if (!url.includes("if VIDEO_PATH_RE.search(prompt) or not INTENT_RE.search(prompt):"))
    throw new Error("网址输入提示的实现已变化");
  const urlChanged = url
    .replace(
      "from hook_common import read_stdin_json",
      "from hook_common import read_stdin_json, project_dir\nfrom offline_hook_paths import local_videos",
    )
    .replace(
      /^URL_RE = .*$/m,
      String.raw`URL_RE = re.compile(r"https?://[^\s'\"()\[\]<>,;，、。]+", re.IGNORECASE)`,
    )
    .replace(/VIDEO_PATH_RE = re\.compile\([\s\S]*?\n# 任务词/, "# 任务词")
    .replace(
      "if VIDEO_PATH_RE.search(prompt) or not INTENT_RE.search(prompt):",
      "if next(local_videos(prompt, project_dir()), None) or not INTENT_RE.search(prompt):",
    )
    .replace('u = m.group(0).rstrip("/.")', 'u = m.group(0).rstrip(".,，。;；!?")');
  await rewrite("check_url_input.py", url, urlChanged);
  const closeout = await readFile(join(root, "hooks/check_closeout.py"), "utf8");
  await rewrite(
    "check_closeout.py",
    closeout,
    closeout.replaceAll("python3 <plugin_root>", "会话开头给出的离线启动器 python <plugin_root>"),
  );
  return modifications;
}
