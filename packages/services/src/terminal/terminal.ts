import type { Event } from "@tcode/rpc";
import { ServiceChannels } from "@tcode/shared";
import { createServiceDescriptor } from "../descriptors.js";
import type { TerminalFontFamilySource, TerminalThemeProfile } from "./terminalProfile.js";

export interface TerminalWindowsPtyInfo {
  backend: "conpty" | "winpty";
  buildNumber?: number;
}

export interface ITerminalService {
  create(params: { cols: number; rows: number; cwd?: string }): Promise<{
    id: string;
    shell: string;
    fontFamily: string;
    fontSize?: number;
    theme?: TerminalThemeProfile;
    fontFamilySource: TerminalFontFamilySource;
    windowsPty?: TerminalWindowsPtyInfo;
  }>;
  /** 写入终端输入；终端已退出或释放后静默忽略，避免退出竞态产生未处理拒绝。 */
  write(params: { id: string; data: string }): Promise<void>;
  /** 调整终端尺寸；终端已退出或释放后静默忽略。 */
  resize(params: { id: string; cols: number; rows: number }): Promise<void>;
  dispose(params: { id: string }): Promise<void>;
  /** 启动 cwd 位于 path 内的终端 id；只看启动目录，shell 内 cd 不追踪。 */
  listTerminalIdsUnderPath(params: { path: string }): Promise<string[]>;
  onDynamicData(id: string): Event<string>;
  onDynamicExit(id: string): Event<number>;
}

export const ITerminalService = createServiceDescriptor<ITerminalService>(ServiceChannels.Terminal);
