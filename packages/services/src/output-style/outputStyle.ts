import type { OutputStyle, OutputStyleConfig, OutputStyleSnapshot } from "@tcode/shared";
import { ServiceChannels } from "@tcode/shared";
import { createServiceDescriptor } from "../descriptors.js";
import type { Event } from "@tcode/rpc";

export interface IOutputStyleService {
  readonly onDidChange?: Event<void>;
  /** 远端导入只接收显式选择后读取的正文，不在目标 Host 解释桌面路径。 */
  importStyleContent(params: { content: string; filename?: string }): Promise<void>;
  /** 解析当前内容；默认风格返回 null，失效的选择明确失败。 */
  resolveActiveStyle(): Promise<OutputStyleSnapshot | null>;
  /** 用户显式选择文件后只读导入，不改第三方源文件。 */
  importStyle(params: { path: string }): Promise<void>;
  /**
   * 加载所有可用的 output styles
   */
  listStyles(): Promise<{ styles: OutputStyle[] }>;

  /**
   * 添加新的 output style
   */
  addStyle(params: { config: OutputStyleConfig }): Promise<void>;

  /**
   * 更新现有的 output style
   */
  updateStyle(params: { id: string; config: OutputStyleConfig }): Promise<void>;

  /**
   * 删除 output style
   */
  deleteStyle(params: { id: string }): Promise<void>;

  /**
   * 获取用户 output styles 目录路径
   */
  getUserStylesDirectory(): Promise<{ path: string }>;

  /**
   * 设置当前激活的 output style
   */
  setActiveStyle(params: { styleId: string }): Promise<void>;

  /**
   * 获取当前激活的 output style
   */
  getActiveStyle(): Promise<{ styleId: string | null }>;
}

export const IOutputStyleService = createServiceDescriptor<IOutputStyleService>(
  ServiceChannels.OutputStyle,
);
