import { pathToFileURL } from "node:url";
import { resolveInstalledComputerUseRuntime } from "./plugin-runtime.js";

/** 每个 node_repl 运行时绑定一份已校验插件；原版 session、元素、截图和停止状态由原版库持有。 */
export function createComputerUseRuntime(options = {}) {
  let runtime;
  let disposed = false;
  const load = () => {
    if (disposed) throw new Error("Computer Use 运行时已退出");
    runtime ??= (async () => {
      const descriptor = await resolveInstalledComputerUseRuntime({
        pluginRoot:
          options.pluginRoot ??
          options.env?.TCODE_CUA_PLUGIN_ROOT ??
          process.env.TCODE_CUA_PLUGIN_ROOT,
        electronVersion: options.electronVersion,
        clientVersion:
          options.clientVersion ?? options.env?.TCODE_APP_VERSION ?? process.env.TCODE_APP_VERSION,
      });
      const module = await import(pathToFileURL(descriptor.runtimeEntry).href);
      if (disposed) throw new Error("Computer Use 运行时已退出");
      return module.createComputerUseRuntime(options);
    })();
    return runtime;
  };
  return {
    async execute(input) {
      const instance = await load();
      if (disposed) throw new Error("Computer Use 运行时已退出");
      const result = await instance.execute(input);
      if (disposed) throw new Error("Computer Use 结果所属运行时已退出");
      return result;
    },
    async closeSession(context) {
      if (runtime) await (await runtime).closeSession(context);
    },
    async dispose() {
      disposed = true;
      if (runtime)
        await runtime.then(
          (instance) => instance.dispose(),
          () => {},
        );
    },
  };
}
