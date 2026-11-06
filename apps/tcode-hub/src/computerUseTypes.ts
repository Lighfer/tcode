/** 从已核验分发包读取的兼容声明；持久化与市场选择共用，不依赖任何实现层。 */
export interface ComputerUseCompatibility {
  minimumClientVersion: string;
  electronVersion: string;
  runtimeFingerprint: string;
}
