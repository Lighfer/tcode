/**
 * 远端 Host 在握手时声明的可选能力。旧 Host 可省略整个 capabilities 或其中字段；
 * 显式声明时只接受字面量 true，客户端据此决定是否创建对应 RPC 代理。
 */
export interface HelloCapabilities {
  managedWorktrees?: true;
  /** 远端已注册统一用户配置同步服务，设备同步记录仍只属于桌面本机。 */
  userConfigSync?: true;
}

export interface HelloMessage {
  type: "tcode-hello";
  version: string;
  platform: string;
  arch: string;
  pid: number;
  capabilities?: HelloCapabilities;
}

export interface HelloAckMessage {
  type: "tcode-hello-ack";
  version: string;
  clientId: string;
}
