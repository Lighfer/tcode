import { createHash } from "node:crypto";
import {
  completeNewModelSelection,
  validateModelSelectionOptions,
  type ModelSelectionView,
} from "@tcode/provider";
import { TCODE_MODEL_REASONING_SEPARATOR } from "@tcode/shared";
import {
  SessionControlError,
  type AppSessionRef,
  type AppTrustedContext,
  type MutationResult,
} from "@tcode/session-control/contracts";
import type { CommandAck, ConversationSnapshot } from "@tcode/shared/tcode-protocol-v4";
import type { ProjectDirectories } from "#src/project/contract.js";
import type { AppControlServiceDependencies } from "#src/app-control/contract.js";

export function appControlCommandId(context: AppTrustedContext, requestId: string): string {
  return `app-control-${createHash("sha256")
    .update(JSON.stringify([context.callerId, requestId]))
    .digest("hex")}`;
}

export function appControlDelivery(value: "startNow" | "queue" | "guide" | undefined) {
  return value === "startNow"
    ? ("start_now" as const)
    : value === "queue"
      ? ("queued" as const)
      : ("unknown" as const);
}

export function appControlMutationResult(ack: CommandAck, requestId: string): MutationResult {
  return {
    requestId,
    status:
      ack.status === "accepted" || ack.status === "duplicate" || ack.status === "noop"
        ? "applied"
        : "rejected",
    ...(ack.reasonCode ? { reason: ack.reasonCode } : {}),
  };
}

export async function resolveAppCreationDirectories(
  sourceServerId: string,
  directories: ProjectDirectories,
  resolveIdentity?: (workspacePath: string) => Promise<string>,
): Promise<ProjectDirectories> {
  if (sourceServerId === "local") return directories;
  if (!resolveIdentity)
    throw new SessionControlError(
      "unavailable",
      "Remote creation identity resolver is unavailable",
    );
  const workspaceIdentity = await resolveIdentity(directories.workspacePath);
  if (!workspaceIdentity.trim())
    throw new SessionControlError("unavailable", "Remote creation identity is unavailable");
  if (directories.workspaceIdentity && directories.workspaceIdentity !== workspaceIdentity)
    throw new SessionControlError("conflict", "Remote creation identity changed");
  return { ...directories, workspaceIdentity };
}

export async function resolveAppForkBoundary(
  agent: AppControlServiceDependencies["agent"],
  session: AppSessionRef,
  atMessage: string,
  initial: ConversationSnapshot,
  signal?: AbortSignal,
): Promise<{
  target: { rowId: number; entityId: string };
  baseRevision: number;
  baseLogEpoch: string;
}> {
  let rows = initial.rows.window;
  let revision = initial.revision;
  let more =
    initial.rows.firstRowId !== null &&
    (rows.length === 0 || rows[0]!.rowId > initial.rows.firstRowId);
  let before = rows[0]?.rowId;
  while (true) {
    if (signal?.aborted) throw new SessionControlError("cancelled", "Fork lookup cancelled");
    const row = rows.findLast(
      (item) =>
        item.kind === "assistantText" &&
        (item.assistantResponseId === atMessage || item.entityId === atMessage) &&
        item.actions?.canFork,
    );
    if (row) {
      if (!row.actions?.canFork || !row.entityId)
        throw new SessionControlError("unavailable", "Message is not a stable fork boundary");
      return {
        target: { rowId: row.rowId, entityId: row.entityId },
        baseRevision: revision,
        baseLogEpoch: initial.logEpoch,
      };
    }
    if (!more) throw new SessionControlError("unavailable", "Stable fork message was not found");
    const page = await agent.conversationRowsRangeV4({
      workspacePath: session.workspacePath,
      workspaceIdentity: session.workspaceIdentity,
      sessionId: session.sessionId,
      beforeRowId: before,
      limit: 200,
    });
    if (page.atLogEpoch !== initial.logEpoch)
      throw new SessionControlError("conflict", "Fork history changed owner epoch");
    const next = page.rows[0]?.rowId;
    if (page.rows.length === 0 || (before !== undefined && (next === undefined || next >= before)))
      throw new SessionControlError("unavailable", "Fork history cursor did not advance");
    rows = page.rows;
    revision = page.atRevision;
    more = page.hasMore;
    before = next;
  }
}

/**
 * 把 `modelId`、`providerId/modelId` 及可选 `$<level>` 后缀解析成完整选择，未传时使用偏好模型。
 * 必须唯一匹配、provider 未隐藏且选项合法，否则拒绝派发。
 */
export async function resolveAppModelSelection(
  models: AppControlServiceDependencies["models"],
  model: string | undefined,
) {
  const view = await models.getView();
  let selection = view.preferredSelection;
  if (model) {
    // 同一字符串可能是完整模型 ID（模型 ID 允许含 `/` 或 `$`），也可能是「模型 + `$<level>`」。
    // 两种读法同时成立时拒绝，避免静默选到另一个模型。
    const exact = catalogMatches(view, model);
    const split = splitReasoningLevel(model);
    if (split.syntaxError) {
      throw new SessionControlError("invalid_input", split.syntaxError);
    }
    const suffix =
      split.level === undefined
        ? undefined
        : resolveLevelSuffix(view, split.reference, split.level);
    if (exact.length > 0 && suffix?.selection) {
      const literal = exact.length === 1 ? exact[0]! : undefined;
      const target = literal
        ? `${literal.providerId}/${literal.modelId}`
        : `${split.reference} (${exact.length} candidates)`;
      throw new SessionControlError(
        "invalid_input",
        `\`${model}\` matches both the model \`${target}\` and the \`${split.level}\` level of \`${split.reference}\`. Pass the model without a level suffix, or pick a model whose id has no \`$\`.`,
      );
    }
    let resolvedSelection = selection;
    if (suffix?.selection) {
      resolvedSelection = suffix.selection;
    } else if (exact.length === 1) {
      resolvedSelection = completeNewModelSelection(view, exact[0]!);
    } else if (suffix?.error) {
      throw suffix.error;
    } else {
      if (split.level !== undefined && !split.syntaxError) {
        const referenceMatches = catalogMatches(view, split.reference);
        if (referenceMatches.length > 1) {
          throw new SessionControlError(
            "invalid_input",
            `\`${split.reference}\` matches more than one provider; pass \`provider/model$${split.level}\` to disambiguate.`,
          );
        }
      }
      throw new SessionControlError("invalid_input", "Model selection is missing or ambiguous");
    }
    selection = resolvedSelection;
  }
  const provider = view.providers.find((item) => item.providerId === selection?.providerId);
  const resolved = provider?.models.find((item) => item.modelId === selection?.modelId);
  if (
    !selection ||
    !resolved ||
    provider?.config.visibility === "hidden" ||
    !validateModelSelectionOptions(resolved, selection).ok
  )
    throw new SessionControlError(
      "unavailable",
      "A complete executable model selection is required",
    );
  return { ...selection, options: { ...selection.options } };
}

/** 候选集：`modelId` 或 `providerId/modelId` 精确匹配；是否唯一由调用方判定。 */
function catalogMatches(view: ModelSelectionView, reference: string) {
  return view.providers.flatMap((provider) =>
    provider.models
      .filter(
        (candidate) =>
          candidate.modelId === reference ||
          `${provider.providerId}/${candidate.modelId}` === reference,
      )
      .map((candidate) => ({ providerId: provider.providerId, modelId: candidate.modelId })),
  );
}

/**
 * 切出可选的 `$<level>`。只检查第一个 `/` 之后的后缀区，Provider 字面标识中的 `$` 不参与分隔符计数；
 * 后缀区的 `$` 出现在开头、紧跟 Provider 分隔 `/`、位于末尾或出现多次时记录语法错误。
 * 模型 ID 本身含 `$` 的完整 ID 仍由精确匹配路径兼容。
 */
function splitReasoningLevel(text: string): {
  reference: string;
  level?: string;
  syntaxError?: string;
} {
  const firstSlash = text.indexOf("/");
  const searchFrom = firstSlash === -1 ? 0 : firstSlash + 1;
  const dollarIndexes: number[] = [];
  for (let index = searchFrom; index < text.length; index += 1) {
    if (text[index] === TCODE_MODEL_REASONING_SEPARATOR) dollarIndexes.push(index);
  }
  if (dollarIndexes.length === 0) return { reference: text };

  if (dollarIndexes[0] === searchFrom) {
    return {
      reference: text,
      syntaxError: `Invalid model selection \`${text}\`: a reasoning level suffix cannot start with \`${TCODE_MODEL_REASONING_SEPARATOR}\`.`,
    };
  }
  if (text.endsWith(TCODE_MODEL_REASONING_SEPARATOR)) {
    return {
      reference: text,
      syntaxError: `Invalid model selection \`${text}\`: a reasoning level suffix cannot end with \`${TCODE_MODEL_REASONING_SEPARATOR}\`.`,
    };
  }
  if (dollarIndexes.length > 1) {
    return {
      reference: text,
      syntaxError: `Invalid model selection \`${text}\`: more than one \`${TCODE_MODEL_REASONING_SEPARATOR}\` separator is not allowed.`,
    };
  }

  const index = dollarIndexes[0]!;
  return {
    reference: text.slice(0, index),
    level: text.slice(index + TCODE_MODEL_REASONING_SEPARATOR.length),
  };
}

type ModelIdentity = { providerId: string; modelId: string };

type LevelSuffixResolution =
  | { selection: ModelIdentity & { options: { reasoningLevel: string } }; error?: undefined }
  | { error: SessionControlError; selection?: undefined };

/**
 * 解析「模型 + `$<level>`」读法。模型必须唯一匹配；档位优先精确匹配，忽略大小写匹配必须唯一，
 * 非法档位错误中列出该模型的全部合法档位。
 */
function resolveLevelSuffix(
  view: ModelSelectionView,
  reference: string,
  level: string,
): LevelSuffixResolution | undefined {
  const matches = catalogMatches(view, reference);
  if (matches.length !== 1) return undefined;
  const target = matches[0]!;
  const model = view.providers
    .find((provider) => provider.providerId === target.providerId)
    ?.models.find((candidate) => candidate.modelId === target.modelId);
  const values = model?.config.optionSpecs.reasoningLevel.values ?? [];
  const wanted = level.trim().toLowerCase();
  const folded = values.filter((value) => value.trim().toLowerCase() === wanted);
  const exact = values.find((value) => value === level);
  const id = `${target.providerId}/${target.modelId}`;
  const fail = (message: string): LevelSuffixResolution => ({
    error: new SessionControlError("invalid_input", message),
  });
  const resolve = (matched: string): LevelSuffixResolution => ({
    selection: { ...target, options: { reasoningLevel: matched } },
  });

  if (values.length === 0) {
    return fail(
      `${id} has no reasoning levels. Omit the \`${TCODE_MODEL_REASONING_SEPARATOR}\` suffix.`,
    );
  }
  if (exact) return resolve(exact);
  if (folded.length > 1) {
    return fail(
      `\`${level}\` matches more than one level of ${id}. Pass it exactly as listed: ${folded.join(", ")}.`,
    );
  }
  if (folded.length === 1) return resolve(folded[0]!);
  return fail(
    `\`${level}\` is not a reasoning level of ${id}. Its levels are: ${values.join(", ")}.`,
  );
}
