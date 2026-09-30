import type { TCodeProviderUpdateAccountConfigResult } from "@tcode/shared";
import { ProtocolRequestError, type TCodeProtocolAgentServerContext } from "./server-types.js";

/**
 * 官方 Account Provider Config 已下线。协议不再接受 Host 下发的官方账号 overlay。
 */
export async function updateAccountProviderConfig(
  _context: TCodeProtocolAgentServerContext,
  _params: unknown,
): Promise<TCodeProviderUpdateAccountConfigResult> {
  throw new ProtocolRequestError(-32018, "Official account provider config is no longer supported");
}
