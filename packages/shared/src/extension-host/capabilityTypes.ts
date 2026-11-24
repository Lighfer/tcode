import { z } from "zod";
import type { CapabilityGrant, ExtensionProtocolName } from "#src/extension-host/grants.js";

/** 单条扩展能力的元信息声明：拆分独立文件以控制 capability 目录单文件行数。 */
export interface CapabilityDef {
  kind: "call" | "subscribe";
  input: z.ZodType;
  output: z.ZodType;
  backend: "service" | "pump" | "renderer";
  grant: CapabilityGrant;
  protocol?: ExtensionProtocolName;
  requestIdentity?: true;
}
