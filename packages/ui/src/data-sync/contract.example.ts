import type { DataSyncDialogProps } from "./contract.js";
/** 已有连接的服务对象是目标代际；断连时不提供目标，也不退回本机。 */
export function exampleDataSyncDialogProps(
  input: Pick<
    DataSyncDialogProps,
    "sourceServices" | "targetServices" | "onPushFinished" | "onOpenChange"
  >,
): DataSyncDialogProps {
  return {
    ...input,
    open: true,
    online: Boolean(input.targetServices),
    device: {
      remoteSessionId: "existing-connection",
      name: "开发环境",
      description: "SSH · 示例环境",
      remoteKind: "ssh",
    },
  };
}
