export interface HelloMessage {
  type: "tcode-hello";
  version: string;
  platform: string;
  arch: string;
  pid: number;
}

export interface HelloAckMessage {
  type: "tcode-hello-ack";
  version: string;
  clientId: string;
}
