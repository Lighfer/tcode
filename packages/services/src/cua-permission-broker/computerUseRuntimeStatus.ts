// Computer Use 运行时状态的只读投影类型：设置页经 Host 读取，不含本机路径、说明文本和异常栈。
// 约定见 computer-use.spec.md「运行时状态与失败原因」。
// 本文件只有类型导出，renderer 引用时不会带入 Node 依赖。
import type { ComputerUseRuntimeFailureCode } from "@tcode/tcode-cua/plugin-runtime";

/** 失败原因码；unknown 表示校验抛出了未归类的错误。 */
export type ComputerUseRuntimeStatusFailureCode = ComputerUseRuntimeFailureCode | "unknown";

/** 对外的失败视图：原因码加必要的版本事实，界面按原因码选择本地化文案。 */
export interface ComputerUseRuntimeFailureView {
  readonly code: ComputerUseRuntimeStatusFailureCode;
  readonly details?: Readonly<Record<string, string>>;
}

export type ComputerUseRuntimeStatus =
  /** 不适用或无需校验：非 Windows 本机、远端、插件未安装或未启用、安装包缺失。 */
  | { readonly state: "inactive" }
  /** 插件已启用，完整校验通过。 */
  | { readonly state: "ready"; readonly pluginVersion: string }
  /** 插件已启用且安装包在位，但校验失败。 */
  | { readonly state: "unavailable"; readonly failure: ComputerUseRuntimeFailureView };
