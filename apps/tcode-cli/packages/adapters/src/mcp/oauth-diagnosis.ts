import {
  runMcpInteractiveAuthorization,
  type McpInteractiveAuthorizationOutcome,
} from "./oauth-interactive.js";
import { loadDiscoveryRecord } from "./oauth-shared.js";

type McpInteractiveAuthorizationInput = Parameters<typeof runMcpInteractiveAuthorization>[0];

/**
 * 服务器返回 401，但 discovery 既没有找到受保护资源元数据，也没有找到授权服务器元数据。
 *
 * 这类服务器没有 OAuth 授权入口，要求的是静态令牌；继续提示“重新授权”只会误导用户。
 * 由 `runMcpInteractiveAuthorizationWithDiagnosis` 在授权失败后产生，连接层据此把失败归为
 * `authentication_required`，提示指向请求头里的令牌配置。原始失败（通常是动态注册请求被 404 拒绝）保留在 `cause`。
 */
export class McpOAuthNotAdvertisedError extends Error {
  constructor(serverName: string, options: { cause: unknown }) {
    super(
      `MCP server ${serverName} returned 401 but advertises no OAuth metadata ` +
        "(protected resource and authorization server discovery found nothing); " +
        "if it uses a static token, configure an Authorization header",
      options,
    );
    this.name = "McpOAuthNotAdvertisedError";
  }
}

/**
 * 交互授权事务加失败归因：授权失败后判断服务器是否根本没有 OAuth 入口。
 *
 * 同时满足以下条件才把失败换成 `McpOAuthNotAdvertisedError`，其余情形原样返回事务结果：
 * - 授权地址还没有展示给用户。地址一旦展示，说明 OAuth 流程已走到浏览器步骤，之后的失败
 *   （等待超时、用户拒绝）与“没有入口”无关；没有元数据但可用默认端点完成 OAuth 的老式服务器也据此排除。
 * - 不是 403 权限不足触发的重新授权（`forceReauthorization`）：服务器此前走过 OAuth。
 * - discovery 记录存在，且两类元数据都没有。没有记录（例如连不上服务器）时无法判断。
 *
 * @param run 授权事务实现，默认是真实事务；仅测试注入替身。
 */
export async function runMcpInteractiveAuthorizationWithDiagnosis(
  input: McpInteractiveAuthorizationInput,
  run: typeof runMcpInteractiveAuthorization = runMcpInteractiveAuthorization,
): Promise<McpInteractiveAuthorizationOutcome> {
  let authorizationUrlSurfaced = false;
  const outcome = await run({
    ...input,
    onAuthorizationRequired: async (context) => {
      authorizationUrlSurfaced = true;
      await input.onAuthorizationRequired?.(context);
    },
  });

  if (outcome.status !== "failed" || authorizationUrlSurfaced || input.forceReauthorization) {
    return outcome;
  }

  const discovery = await loadDiscoveryRecord(input.credentialStore, input.keyPrefix);
  if (!discovery || discovery.resourceMetadata || discovery.authorizationServerMetadata) {
    return outcome;
  }

  input.logger?.info(
    "MCP OAuth discovery found no OAuth metadata, treating server as static token",
    {
      event: "mcp.oauth.discovery.not_advertised",
      adapterInstanceId: input.adapterInstanceId,
      credentialKeyPrefix: input.keyPrefix,
      mcpServerName: input.serverName,
      processId: process.pid,
    },
  );

  return {
    status: "failed",
    error: new McpOAuthNotAdvertisedError(input.serverName, { cause: outcome.error }),
  };
}
