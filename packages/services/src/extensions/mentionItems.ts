import {
  EXTENSION_SLOTS,
  MENTION_ITEMS_ERROR_CODES,
  type ExtensionStaticTable,
  type IExtensionHostChannel,
  type MentionCommandArgs,
  type MentionItemsResult,
  type ProvideMentionItemsInput,
  type StaticSlotItem,
} from "@tcode/shared/extension-host";
import { tcodeProtocolErrorCodes } from "@tcode/shared";
import type { ServiceLogger } from "#src/logger/serviceLogger.js";
import {
  TCODE_AGENT_RUNTIME_UNAVAILABLE_CODE,
  type ITCodeAgentService,
} from "#src/tcode-agent/tcodeAgent.js";

export interface MentionItemsRouterDeps {
  staticTable(): ExtensionStaticTable;
  connection(): { gen: number; host: IExtensionHostChannel } | null;
  agent: Pick<ITCodeAgentService, "getPluginMentionItems">;
  logger: Pick<ServiceLogger, "debug" | "warn">;
}

const MENTION_SLOT = "composer.mention";
const commandResultSchema = EXTENSION_SLOTS[MENTION_SLOT].commandResult;
const MAX_REPORTED_ISSUE_PATHS = 5;

function findMentionItem(table: ExtensionStaticTable, entry: string): StaticSlotItem | undefined {
  for (const plugin of table.plugins) {
    const item = plugin.slotItems.find((candidate) => candidate.id === entry);
    if (item) return item.slot === MENTION_SLOT ? item : undefined;
  }
  return undefined;
}

function toolErrorCode(error: unknown): string {
  if (typeof error === "object" && error !== null) {
    const data = (error as { data?: unknown }).data;
    if (typeof data === "object" && data !== null) {
      const code = (data as { code?: unknown }).code;
      if (typeof code === "string" && code.length > 0) return code;
    }
    const code = (error as { code?: unknown }).code;
    if (
      code === tcodeProtocolErrorCodes.sessionUnavailable ||
      code === TCODE_AGENT_RUNTIME_UNAVAILABLE_CODE
    ) {
      return MENTION_ITEMS_ERROR_CODES.sessionUnavailable;
    }
  }
  return MENTION_ITEMS_ERROR_CODES.internal;
}

export function createMentionItemsRouter(
  deps: MentionItemsRouterDeps,
): (input: ProvideMentionItemsInput) => Promise<MentionItemsResult> {
  const fail = (seq: number, code: string): MentionItemsResult => ({ seq, status: "error", code });

  const runCommand = async (
    input: ProvideMentionItemsInput,
    item: StaticSlotItem,
  ): Promise<MentionItemsResult> => {
    const target = deps.connection();
    if (!target) return fail(input.seq, MENTION_ITEMS_ERROR_CODES.hostUnavailable);
    let value: unknown;
    try {
      value = await target.host.executeCommand({
        commandId: item.target.id,
        scope: input.scope,
        args: { query: input.query } satisfies MentionCommandArgs,
      });
    } catch {
      return fail(input.seq, MENTION_ITEMS_ERROR_CODES.commandFailed);
    }
    const parsed = commandResultSchema.safeParse(value);
    if (!parsed.success) {
      deps.logger.warn(
        undefined,
        `mention command result invalid entry=${item.id} paths=${parsed.error.issues
          .slice(0, MAX_REPORTED_ISSUE_PATHS)
          .map((issue) => issue.path.join(".") || "<root>")
          .join(",")}`,
      );
      return fail(input.seq, MENTION_ITEMS_ERROR_CODES.invalidResult);
    }
    return { seq: input.seq, status: "ok", items: parsed.data };
  };

  const callTool = async (
    input: ProvideMentionItemsInput,
    item: StaticSlotItem,
  ): Promise<MentionItemsResult> => {
    if (input.scope.kind !== "session") {
      return fail(input.seq, MENTION_ITEMS_ERROR_CODES.noSession);
    }
    const query = deps.agent.getPluginMentionItems;
    if (!query) return { seq: input.seq, status: "unsupported" };
    try {
      const result = await query({
        workspacePath: input.scope.workspace.workspacePath,
        ...(input.scope.workspace.workspaceIdentity
          ? { workspaceIdentity: input.scope.workspace.workspaceIdentity }
          : {}),
        sessionId: input.scope.sessionId,
        pluginId: item.pluginId,
        tool: item.target.id,
        query: input.query,
      });
      return result.supported
        ? { seq: input.seq, status: "ok", items: result.items }
        : { seq: input.seq, status: "unsupported" };
    } catch (error) {
      return fail(input.seq, toolErrorCode(error));
    }
  };

  return async (input) => {
    const startedAt = Date.now();
    const item = findMentionItem(deps.staticTable(), input.entry);
    const result = !item
      ? fail(input.seq, MENTION_ITEMS_ERROR_CODES.notDeclared)
      : item.target.kind === "command"
        ? await runCommand(input, item)
        : item.target.kind === "tool"
          ? await callTool(input, item)
          : fail(input.seq, MENTION_ITEMS_ERROR_CODES.notDeclared);
    const summary = `entry=${input.entry} target=${item?.target.kind ?? "none"} seq=${input.seq} ${
      result.status === "ok"
        ? `items=${result.items.length}`
        : result.status === "error"
          ? `code=${result.code}`
          : "unsupported"
    } ms=${Date.now() - startedAt}`;
    if (result.status === "error") deps.logger.warn(undefined, `mention items error ${summary}`);
    else deps.logger.debug(undefined, `mention items ${summary}`);
    return result;
  };
}
