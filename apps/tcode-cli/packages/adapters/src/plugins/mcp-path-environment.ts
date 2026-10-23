/**
 * 三组插件路径变量共用宿主加载器给定的同一上下文。这里不读取进程环境、不创建目录，
 * 也不生成插件身份；manifest 的变量替换、敏感字段检查和最终身份覆盖仍由 MCP 解析器拥有。
 */
export function createPluginPathEnvironment(input: {
  pluginRoot: string;
  dataPath: string;
  workingDirectory: string;
}): Record<string, string> {
  const result: Record<string, string> = {};
  for (const prefix of ["TCODE", "CLAUDE", "ZCODE"]) {
    result[`${prefix}_PLUGIN_ROOT`] = input.pluginRoot;
    result[`${prefix}_PLUGIN_DATA`] = input.dataPath;
    result[`${prefix}_PROJECT_DIR`] = input.workingDirectory;
  }
  return result;
}
