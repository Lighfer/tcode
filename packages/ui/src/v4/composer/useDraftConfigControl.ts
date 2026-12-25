import { useTCodeIntl } from "@/i18n/IntlProvider.js";
import { useTCodeAgentService } from "@/hooks/useTCodeAgentService.js";
import { toast } from "@/components/ui/toast.js";
import {
  applyComposerPermissionGrant,
  reconcileComposerPermissionMode,
} from "@/v4/composer/composerPermissionGrant.js";
/* eslint-disable max-lines -- Composer 草稿 owner 同时收口选择、正文与提交生命周期，保持单一状态边界。 */
// Composer 的模式/模型选择与正文使用同一 scope 草稿；Session 只提供一次初始化种子。
// 菜单点击立即保存 Renderer 意图，Prewarm 与 Submission 只消费它，不反向覆盖。
//
// Workspace presentation 水合只提供 mode 与 slash commands；模型候选、能力和首选值
// 统一来自目标 Host ModelSelectionView。
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { TCODE_AGENT_PROVIDER, resolveExecutionState } from "@tcode/shared";
import { applyComposerPlanTransition } from "@/v4/composer/composerPlanTransition.js";
import type {
  TCodeConfigOption,
  ModelSelection,
  TCodeProvider,
  TCodeSlashCommand,
} from "@tcode/shared";
import type { SessionConfigState, SessionModelTransition } from "@tcode/shared/tcode-protocol-v4";
import type { IModelSelectionService } from "@tcode/services";
import { completeNewModelSelection } from "@tcode/provider";
import {
  useModelSelectionServiceView,
  type ModelSelectionRead,
} from "@/hooks/useModelSelectionView.js";
import { submissionModeSchema } from "@tcode/shared/tcode-protocol-v4";
import { prepareWorkspaceWithTCodeSessionService } from "@/hooks/useWorkspacePrepare.js";
import { useTCodeSessionService } from "@/hooks/useTCodeSessionService.js";
import { useSettings } from "@/hooks/useSettingService.js";
import { parseModelPickerValue } from "@/lib/tcodeSessionProjection.js";
import { initializeNewTaskDraft } from "@/v4/composer/newTaskDraft.js";
import {
  resolveComposerModelSelection,
  type ComposerDraftConfig,
} from "@/v4/composer/composerSubmissionConfig.js";
import {
  clearV4ComposerDraft,
  persistV4ComposerDraft,
  readV4ComposerDraft,
  V4_DRAFT_SCOPE_ROOT,
  type V4ComposerDraft,
} from "@/v4/composer/composerDraftStore.js";
import { resolveAppFollowupMode } from "@/v4/composer/followupModeSettings.js";
import { isComposerEditScopeId } from "@/composer-edit-mode/contract.js";
import { resolveFallbackDraftSelection } from "@/v4/composer/onlineModelFallback.js";
import { readWorkspaceModelFallbackChain } from "@/lib/modelFallbackSettings.js";
import { logger } from "@/logger.js";
import { useTCodeSessionStore } from "@/store/tcodeSessionStore.js";
import { createCatalogHydrationController } from "@/v4/composer/catalogHydrationController.js";
import { shouldSkipEmptyCatalogHydration } from "@/lib/slashCommandsEquality.js";

/**
 * 目录水合单飞（per workspaceKey）：draft、已有 session 和严格模式双挂载共享一次 RPC。
 * `version` 是发起时的 draftRuntimeInvalidationVersion；作废后旧代的结果不再写回。
 */
function readCatalogVersion(workspaceKey: string): number {
  return (
    useTCodeSessionStore.getState().workspaces[workspaceKey]?.draftRuntimeInvalidationVersion ?? 0
  );
}

const workspaceCatalogHydrationFlights = createCatalogHydrationController<
  Awaited<ReturnType<typeof prepareWorkspaceWithTCodeSessionService>>
>({ readVersion: readCatalogVersion, logger });

export function applyDraftModelSelection(
  current: Partial<SessionConfigState>,
  model: ModelSelection,
): Partial<SessionConfigState> {
  const next = {
    ...current,
    modelSelection: {
      providerId: model.providerId,
      modelId: model.modelId,
      ...(model.options ? { options: { ...model.options } } : {}),
    },
    provider: model.providerId,
    model: model.modelId,
  };
  // thought 是模型的附属配置。切模型后保留源 thought 会让首发前配置屏障
  // 在目标模型已切成功后把它当成“同模型显式切 thought”再次写入，必须先清除。
  delete next.thought;
  return next;
}

export function shouldHydrateWorkspaceCatalog(params: {
  configOptions: readonly TCodeConfigOption[];
  sessionId: string | null;
  slashCommands: readonly TCodeSlashCommand[];
}): boolean {
  const hasModePresentation = params.configOptions.some(
    (option) => option.category === "mode" && option.type === "select",
  );
  // slashCommands 属于 workspace identity，不会随已有 session projection 恢复。
  // 因此已有 session 只要目录为空也必须独立水合；mode 目录也不再借模型目录间接提供。
  return params.slashCommands.length === 0 || !hasModePresentation;
}

export interface DraftConfigControl {
  modelSelectionRead: ModelSelectionRead;
  /** Renderer 下一次提交的配置；Session 只在 scope 首次初始化时提供种子。 */
  draftConfig: ComposerDraftConfig;
  /** 草稿已选 config（partial）；createSession 时经 buildDraftCreateConfigPayload 携带。 */
  draftConfigRef: React.RefObject<ComposerDraftConfig>;
  /** 当前草稿生命周期冻结的初始化 config；只供 prewarm/createSession 建立时使用。 */
  resolveInitialDraftConfig: () => Partial<SessionConfigState> | undefined;
  composerDraft: V4ComposerDraft;
  updateComposerContent: (
    content: Pick<V4ComposerDraft, "text" | "editorStateJson" | "mention">,
  ) => void;
  replaceComposerDraft: (draft: Omit<V4ComposerDraft, "updatedAt">) => void;
  /** 新任务被接纳后，把当前完整 Root Draft 原子式转移到真实 Session scope。 */
  promoteComposerDraft: (createdSessionId: string) => void;
  /** 在提交前捕获原意图；只在权威 accepted 后调用返回函数。 */
  captureAcceptedModelSelection: (
    selection: ModelSelection,
    expectedSelection?: ModelSelection,
  ) => () => void;
  /**
   * 回合内备用模型接手后，让草稿跟随会话的实际选型；返回是否改写了草稿。
   * 只改草稿，不派发会话配置命令。用户已另选其他模型时保持不变，规则见 onlineModelFallback.ts。
   */
  adoptFallbackModelSelection: (
    transition: SessionModelTransition,
    sessionConfig: Pick<SessionConfigState, "modelSelection"> | null | undefined,
  ) => boolean;
  /** 只在权威accepted调用；旧ACK不得消费期间的新点击或不同scope。 */
  captureAcceptedPermissionModeSelection: (
    selection: ComposerDraftConfig["permissionModeSelection"],
  ) => () => void;
  handleDraftSelectModel: (modelProvider: string, model: string, reasoningLevel?: string) => void;
  handleDraftSelectThought: (thought: string) => void;
  handleDraftSwitchMode: (mode: string) => void;
  /** composer 编辑提交已结算：退出编辑态回到原草稿时保留编辑态的模型与 mode（Plan 不保留）。 */
  keepEditConfigOnExit: (editScopeId: string) => void;
  /** 只消费同一预热session的新权限授予事实，不把首次快照当作新授权。 */
  observeDraftPermissionGrant: (
    sourceSessionId: string,
    config: Partial<SessionConfigState>,
  ) => void;
}

interface ComposerState {
  scopeKey: string;
  observedPermission?: { sourceSessionId: string; interactionId?: string };
  draft: V4ComposerDraft;
  /** edit = composer 编辑态的 edit scope：内容与配置由进入编辑态时预填，不跟随 Session 快照。 */
  initialization: "new-task" | "session" | "edit";
}

export function useDraftConfigControl(params: {
  workspacePath: string;
  workspaceIdentity?: string;
  provider?: TCodeProvider;
  /** 会话切换读取对应 scope；已有空选择也必须保留。 */
  sessionId: string | null;
  /** 项目草稿与历史会话共用同一持久入口，scope 不改变文件身份。 */
  newTaskScopeId?: string;
  projectId?: string | null;
  /** 仅匹配当前 Session 的首份投影可用作初始化；null 表示还没恢复完成。 */
  sessionConfig?: Partial<SessionConfigState> | null;
  /** provider registry 已通过 renderer readiness 门禁后才允许拉起 Agent。 */
  agentStartupAllowed?: boolean;
  modelSelectionService: IModelSelectionService | null;
  /** composer 编辑态：草稿切到该 Session 的 edit scope，原草稿留在原 scope 不动。 */
  editScopeId?: string | null;
}): DraftConfigControl {
  const { intl } = useTCodeIntl();
  const {
    workspacePath,
    workspaceIdentity,
    provider,
    sessionId,
    newTaskScopeId = V4_DRAFT_SCOPE_ROOT,
    projectId,
    sessionConfig,
    agentStartupAllowed = true,
    modelSelectionService,
    editScopeId = null,
  } = params;
  const workspaceKey = workspaceIdentity?.trim() || workspacePath;
  // 目录水合的代际：作废（如动态工作流模式变化）会清空目录并递增它，effect 据此重读。
  const catalogVersion = useTCodeSessionStore(
    (state) => state.workspaces[workspaceKey]?.draftRuntimeInvalidationVersion ?? 0,
  );
  const workspaceConfigOptions = useTCodeSessionStore(
    (state) => state.workspaces[workspaceKey]?.configOptions,
  );
  const workspaceSlashCommands = useTCodeSessionStore(
    (state) => state.workspaces[workspaceKey]?.slashCommands,
  );
  const displayProvider = provider ?? TCODE_AGENT_PROVIDER;
  const agentService = useTCodeAgentService(workspacePath, null, workspaceIdentity);
  useEffect(() => {
    const subscription = agentService.onDynamicPluginStartupDegraded({
      workspacePath,
      workspaceIdentity,
    })(() => {
      toast(intl.formatMessage({ id: "plugins.startupTimeout" }), {
        variant: "warning",
        durationMs: 10_000,
        dedupeKey: `plugins-startup:${workspaceKey}`,
      });
    });
    return () => subscription.dispose();
  }, [agentService, intl, workspacePath, workspaceIdentity, workspaceKey]);
  const tcodeSessionService = useTCodeSessionService(workspacePath, null, workspaceIdentity);
  const { settings: sharedSettings } = useSettings();
  const appFollowupMode = resolveAppFollowupMode(sharedSettings);
  const scopeId = sessionId === null ? newTaskScopeId : (editScopeId ?? sessionId);
  const scopeKey = JSON.stringify([workspaceKey, scopeId]);
  const loadedScope = useMemo<ComposerState>(
    () => ({
      scopeKey,
      observedPermission: undefined as
        | { sourceSessionId: string; interactionId?: string }
        | undefined,
      draft: readV4ComposerDraft(workspacePath, workspaceIdentity, scopeId) ?? {
        text: "",
        updatedAt: 0,
      },
      initialization: isComposerEditScopeId(scopeId)
        ? "edit"
        : sessionId === null
          ? "new-task"
          : "session",
    }),
    [scopeKey],
  );
  const [storedState, setStoredState] = useState(loadedScope);
  // 进入 composer 编辑态前的原 scope 状态：退出编辑态回到原 scope 时沿用进入前状态。
  const suspendedStateRef = useRef<ComposerState | null>(null);
  const suspended = suspendedStateRef.current;
  const keptEditScopeKeyRef = useRef<string | null>(null);
  let currentState: ComposerState =
    storedState.scopeKey === scopeKey
      ? storedState
      : storedState.initialization === "edit" && suspended?.scopeKey === scopeKey
        ? {
            ...suspended,
            draft: withKeptEditConfig(
              loadedScope.draft.updatedAt > 0 ? loadedScope.draft : suspended.draft,
              keptEditScopeKeyRef.current === storedState.scopeKey ? storedState.draft : null,
            ),
          }
        : loadedScope;
  if (
    storedState.scopeKey !== scopeKey &&
    currentState.initialization === "edit" &&
    storedState.initialization !== "edit"
  ) {
    suspendedStateRef.current = storedState;
  }
  let draft = currentState.draft;
  const modelSelectionRead = useModelSelectionServiceView(
    modelSelectionService,
    true,
    "remote-waiting",
    {
      selection: draft.modelSelection ?? null,
    },
  );
  const modelSelectionView =
    modelSelectionRead.state.status === "ready" ? modelSelectionRead.state.view : null;
  const initializeAsNewTask = sessionId === null || draft.initializeFromNewTask === true;
  if (
    !draft.mode &&
    currentState.initialization !== "edit" &&
    (initializeAsNewTask ? modelSelectionView !== null : sessionConfig != null)
  ) {
    const mode = submissionModeSchema.safeParse(sessionConfig?.mode);
    // Recent 是初始化原意图，不先按旧 Provider 是否仍在候选中删掉；下一次输入读取
    // 由同一解析入口对应当前账号，或暂时留空。否则冷启动会绕过统一账号对应规则。
    // mode 是已初始化标记：历史恢复给出的空选择也是确定结果，后续 Snapshot 不得填满。
    draft =
      initializeAsNewTask && modelSelectionView
        ? initializeNewTaskDraft(
            draft,
            workspacePath,
            workspaceIdentity,
            modelSelectionView,
            projectId,
          )
        : {
            ...draft,
            mode: mode.success && mode.data !== "plan" ? mode.data : "build",
            planEnabled: resolveExecutionState(sessionConfig ?? {}).planEnabled,
            modelSelection: sessionConfig?.modelSelection,
          };
  }
  if (sessionConfig && currentState.initialization !== "edit") {
    draft = reconcileComposerPermissionMode(draft, sessionConfig);
    draft = applyComposerPlanTransition(draft, sessionConfig.planTransition);
    draft = applyComposerPermissionGrant(draft, sessionConfig.permissionGrant);
  }
  if (draft !== currentState.draft) currentState = { ...currentState, draft };
  if (currentState !== storedState) setStoredState(currentState);
  const stateRef = useRef(currentState);
  stateRef.current = currentState;
  // 原因：按 revision 清草稿会把短暂不可用永久写成空选择。这里只派生当前结果，
  // 正文/模式自动保存继续保存 draft 中的原意图；读取未就绪时保留展示，提交由 View 门禁阻断。
  // hook 在 inputKey 变化时不会交出上一份 ready View，因此这里的 View 已是当前草稿的解析结果。
  const effectiveSelection = resolveComposerModelSelection(
    draft.modelSelection,
    modelSelectionView,
  );
  const draftConfig = useMemo<ComposerDraftConfig>(
    () => ({
      mode: draft.mode,
      planEnabled: draft.planEnabled ?? false,
      permissionModeSelection: draft.permissionModeSelection,
      modelSelection: effectiveSelection,
      provider: effectiveSelection?.providerId ?? "",
      model: effectiveSelection?.modelId ?? "",
      thought: effectiveSelection?.options?.reasoningLevel ?? "",
    }),
    [draft.mode, draft.planEnabled, draft.permissionModeSelection, effectiveSelection],
  );
  const draftConfigRef = useRef(draftConfig);
  draftConfigRef.current = draftConfig;
  const lastPersistedDraftRef = useRef<V4ComposerDraft | null>(null);
  useEffect(() => {
    if (
      (draft.mode || draft.initializeFromNewTask) &&
      draft !== lastPersistedDraftRef.current &&
      stateRef.current.draft === draft &&
      stateRef.current.scopeKey === scopeKey
    ) {
      persistV4ComposerDraft(workspacePath, workspaceIdentity, scopeId, draft);
      lastPersistedDraftRef.current = draft;
    }
  }, [draft, scopeKey]);
  const updateComposerDraft = useCallback(
    (update: (current: V4ComposerDraft) => V4ComposerDraft) => {
      // 旧 scope 的延迟编辑器回调不能写入刚切换到的会话。
      if (stateRef.current.scopeKey !== scopeKey) return;
      const previous = stateRef.current.draft;
      const next = update(previous);
      const nextState = { ...stateRef.current, draft: next };
      stateRef.current = nextState;
      const selection =
        next.modelSelection === previous.modelSelection
          ? draftConfigRef.current.modelSelection
          : next.modelSelection;
      draftConfigRef.current = {
        mode: next.mode,
        permissionModeSelection: next.permissionModeSelection,
        planEnabled: next.planEnabled ?? false,
        modelSelection: selection,
        provider: selection?.providerId ?? "",
        model: selection?.modelId ?? "",
        thought: selection?.options?.reasoningLevel ?? "",
      };
      setStoredState(nextState);
      persistV4ComposerDraft(workspacePath, workspaceIdentity, scopeId, next);
      lastPersistedDraftRef.current = next;
    },
    [scopeKey, workspacePath, workspaceIdentity, scopeId],
  );
  const updateDraftConfig = useCallback(
    (update: (current: Partial<SessionConfigState>) => Partial<SessionConfigState>) => {
      const next = update(draftConfigRef.current);
      const mode = submissionModeSchema.safeParse(next.mode);
      updateComposerDraft((current) => ({
        ...current,
        mode: mode.success ? mode.data : current.mode,
        modelSelection: next.modelSelection,
        // 用户已经显式改选，不能再由导入时等待的默认初始化覆盖。
        ...(current.initializeFromNewTask
          ? { mode: mode.success ? mode.data : "build", initializeFromNewTask: undefined }
          : {}),
      }));
    },
    [updateComposerDraft],
  );
  const observeDraftPermissionGrant = useCallback(
    (sourceSessionId: string, config: Partial<SessionConfigState>) => {
      if (sessionId !== null || stateRef.current.scopeKey !== scopeKey) return;
      const previous = stateRef.current.observedPermission;
      const interactionId = config.permissionGrant?.interactionId;
      if (previous?.sourceSessionId === sourceSessionId && previous.interactionId === interactionId)
        return;
      const next = { ...stateRef.current, observedPermission: { sourceSessionId, interactionId } };
      stateRef.current = next;
      setStoredState(next);
      // 先观察来源基线，页面审批产生的新grant才能更新草稿，避免旧快照撤销用户后续选择。
      if (previous?.sourceSessionId !== sourceSessionId || !interactionId) return;
      const mode = submissionModeSchema.safeParse(config.mode);
      if (!mode.success || mode.data === "plan") return;
      updateComposerDraft((current) => ({
        ...applyComposerPermissionGrant(current, config.permissionGrant),
        mode: mode.data,
      }));
    },
    [scopeKey, sessionId, updateComposerDraft],
  );
  const captureAcceptedModelSelection = useCallback(
    (selection: ModelSelection, expectedSelection: ModelSelection = selection): (() => void) => {
      const original = stateRef.current.draft.modelSelection;
      const effective = draftConfigRef.current.modelSelection;
      // 对象键顺序不是选择身份；协议重建同一选择时不能因此丢掉 accepted 写回。
      if (
        effective?.providerId !== expectedSelection.providerId ||
        effective.modelId !== expectedSelection.modelId ||
        effective.options?.reasoningLevel !== expectedSelection.options?.reasoningLevel
      )
        return () => {};
      return () => {
        // 自动对应只在本次提交被接纳后固定；旧 ACK 不得覆盖期间的新意图或新 scope。
        if (
          stateRef.current.scopeKey !== scopeKey ||
          stateRef.current.draft.modelSelection !== original
        )
          return;
        updateComposerDraft((current) => ({ ...current, modelSelection: selection }));
      };
    },
    [scopeKey, updateComposerDraft],
  );
  const adoptFallbackModelSelection = useCallback(
    (
      transition: SessionModelTransition,
      sessionConfig: Pick<SessionConfigState, "modelSelection"> | null | undefined,
    ): boolean => {
      // 旧 scope 的延迟事件不能写入刚切换到的会话草稿。
      if (stateRef.current.scopeKey !== scopeKey) return false;

      const draftSelection = draftConfigRef.current.modelSelection;
      const adopted = resolveFallbackDraftSelection({ transition, sessionConfig, draftSelection });
      if (!adopted) {
        logger.debug("[v4-draft-config] 备用模型接手后保持草稿选型", {
          transitionEventId: transition.eventId,
          transitionOrigin: transition.origin,
          draftModel: draftSelection
            ? `${draftSelection.providerId}/${draftSelection.modelId}`
            : null,
          fromModel: `${transition.from.provider}/${transition.from.model}`,
          toModel: `${transition.to.provider}/${transition.to.model}`,
        });
        return false;
      }

      logger.info("[v4-draft-config] 备用模型接手，草稿跟随会话实际选型", {
        transitionEventId: transition.eventId,
        fromModel: `${transition.from.provider}/${transition.from.model}`,
        toModel: `${adopted.providerId}/${adopted.modelId}`,
        reasoningLevel: adopted.options?.reasoningLevel ?? null,
      });
      updateComposerDraft((current) => ({ ...current, modelSelection: adopted }));
      return true;
    },
    [scopeKey, updateComposerDraft],
  );
  const captureAcceptedPermissionModeSelection = useCallback(
    (selection: ComposerDraftConfig["permissionModeSelection"]): (() => void) =>
      () => {
        if (
          !selection ||
          stateRef.current.scopeKey !== scopeKey ||
          stateRef.current.draft.permissionModeSelection !== selection
        )
          return;
        updateComposerDraft((current) => ({ ...current, permissionModeSelection: undefined }));
      },
    [scopeKey, updateComposerDraft],
  );
  const resolveInitialDraftConfig = useCallback((): Partial<SessionConfigState> | undefined => {
    if (!draftConfigRef.current.mode) return undefined;
    const config: ComposerDraftConfig = { ...draftConfigRef.current };
    delete config.permissionModeSelection;
    if (appFollowupMode) {
      config.followupMode = appFollowupMode;
    }
    const modelFallbackChain = readWorkspaceModelFallbackChain(sharedSettings, workspaceKey);
    if (modelFallbackChain.length > 0) {
      config.modelFallbackChain = modelFallbackChain;
    }
    return config;
  }, [appFollowupMode, sharedSettings, workspaceKey]);

  const updateComposerContent = useCallback(
    (content: Pick<V4ComposerDraft, "text" | "editorStateJson" | "mention">) => {
      updateComposerDraft((current) => ({
        ...current,
        editorStateJson: undefined,
        mention: undefined,
        ...content,
      }));
    },
    [updateComposerDraft],
  );
  const replaceComposerDraft = useCallback(
    (replacement: Omit<V4ComposerDraft, "updatedAt">) => {
      // 撤回编辑替换正文/配置，但不能忘记已经消费的授权，否则旧快照会再次覆盖新选择。
      updateComposerDraft((current) => ({
        ...replacement,
        permissionModeSelection: undefined,
        lastPermissionGrantId: current.lastPermissionGrantId,
        updatedAt: Date.now(),
      }));
    },
    [updateComposerDraft],
  );

  const promoteComposerDraft = useCallback(
    (createdSessionId: string) => {
      if (stateRef.current.scopeKey !== scopeKey || sessionId !== null) return;
      const targetSessionId = createdSessionId.trim();
      if (!targetSessionId) return;
      // 首发成功曾直接删除 Root scope，真实 Session 没有 Composer Draft，
      // 重挂载后又从 Snapshot 初始化。先写目标、再删来源，保留完整正文/模式/选择。
      const written = persistV4ComposerDraft(
        workspacePath,
        workspaceIdentity,
        targetSessionId,
        stateRef.current.draft,
      );
      if (!written) return;
      clearV4ComposerDraft(workspacePath, workspaceIdentity, scopeId);
    },
    [scopeId, scopeKey, sessionId, workspaceIdentity, workspacePath],
  );

  // ── workspace 目录水合（见文件头说明）──
  // 目录已 ready（reload/广播/上次水合写过）则跳过；否则读取最小 workspace presentation。
  useEffect(() => {
    const isDraft = sessionId === null;
    const store = useTCodeSessionStore.getState();
    const workspaceState = store.getWorkspaceState(workspacePath, workspaceIdentity);
    if (!agentStartupAllowed) {
      // V4 目录水合曾在无模型时直接进入 RPC，虽然 Host 不会启动 CLI，
      // renderer 仍会把正常等待态记成 hydration error。readiness 未通过时保持 idle；
      // registry 就绪后依赖变化会自动重新进入本 effect。
      store.setConfigOptionsStatus(workspacePath, "idle", workspaceIdentity);
      return;
    }
    const configOptions = workspaceConfigOptions ?? workspaceState.configOptions ?? [];
    const hasModePresentation = configOptions.some(
      (option) => option.category === "mode" && option.type === "select",
    );
    const slashCommands = workspaceSlashCommands ?? workspaceState.slashCommands;
    const hasSlashCommandCatalog = slashCommands.length > 0;
    const shouldHydrateCatalog = shouldHydrateWorkspaceCatalog({
      configOptions,
      sessionId,
      slashCommands,
    });
    logger.debug("[v4-workspace-catalog] hydration check", {
      catalogScope: isDraft ? "draft" : "known-session",
      hasModePresentation,
      hasSlashCommandCatalog,
      catalogVersion,
      flightInProgress: workspaceCatalogHydrationFlights.hasCurrentFlight(
        workspaceKey,
        catalogVersion,
      ),
      configOptionsStatus: workspaceState.configOptionsStatus,
      workspaceKey,
    });
    // 修复原因：作废前发出的读取拿到的是旧模式的目录（slash 目录里的 `workflow` 由 CLI 当时的
    // 策略决定）。同代的读取共享一次 RPC；旧代仍在飞时另起新代，旧代结果在 then 里丢弃。
    if (workspaceCatalogHydrationFlights.hasCurrentFlight(workspaceKey, catalogVersion)) {
      return;
    }
    if (
      shouldSkipEmptyCatalogHydration({
        slashCommandCount: slashCommands.length,
        catalogVersion,
        emptyCatalogVersion: store.workspaces[workspaceKey]?.emptySlashCatalogVersion ?? null,
      })
    ) {
      return;
    }
    if (!shouldHydrateCatalog) {
      return;
    }

    void workspaceCatalogHydrationFlights.start({
      workspaceKey,
      version: catalogVersion,
      hydrate: () =>
        prepareWorkspaceWithTCodeSessionService({
          workspacePath,
          workspaceIdentity,
          provider: displayProvider,
          tcodeSessionService,
        }),
      apply: (prepareResult) => {
        const baseOptions = prepareResult.configOptions ?? [];
        logger.debug("[v4-workspace-catalog] hydration done", {
          catalogScope: isDraft ? "draft" : "known-session",
          optionCount: baseOptions.length,
          slashCommandCount: prepareResult.slashCommands?.length ?? 0,
          modeCurrentValue: String(
            baseOptions.find((option) => option.category === "mode" && option.type === "select")
              ?.currentValue ?? "",
          ),
          workspaceKey,
        });
        store.applyWorkspaceCatalog(prepareResult, catalogVersion, workspaceIdentity);
      },
      setStatus: (status) => {
        // 成功状态随完整目录原子写入，旧请求的失败也不能覆盖已作废的目录。
        if (status !== "ready") {
          store.setConfigOptionsStatus(workspacePath, status, workspaceIdentity, catalogVersion);
        }
      },
    });
  }, [
    agentStartupAllowed,
    catalogVersion,
    workspaceConfigOptions,
    workspaceSlashCommands,
    displayProvider,
    sessionId,
    workspaceIdentity,
    workspaceKey,
    workspacePath,
    tcodeSessionService,
  ]);

  const handleDraftSelectModel = useCallback(
    (modelProvider: string, model: string, reasoningLevel?: string) => {
      const modelId = modelProvider ? `${modelProvider}/${model}` : model;
      const parsedSelection = parseModelPickerValue(modelId);
      // 用户点击模型只确定模型身份；显式传入 reasoningLevel 时写入（会话内切档位回写草稿）。
      const baseSelection = modelSelectionView
        ? (completeNewModelSelection(modelSelectionView, parsedSelection) ?? parsedSelection)
        : parsedSelection;
      const normalizedThought = reasoningLevel?.trim();
      const modelSelection = normalizedThought
        ? {
            ...baseSelection,
            options: {
              ...baseSelection.options,
              reasoningLevel: normalizedThought,
            },
          }
        : baseSelection;
      logger.debug("[v4-draft-config] select model", {
        modelProvider,
        model,
        modelId,
        modelSelectionProviderId: modelSelection.providerId,
        modelSelectionModelId: modelSelection.modelId,
        workspacePath,
        workspaceIdentity: workspaceIdentity ?? null,
      });
      updateDraftConfig((current) => applyDraftModelSelection(current, modelSelection));
    },
    [modelSelectionView, updateDraftConfig, workspaceIdentity, workspacePath],
  );

  const handleDraftSelectThought = useCallback(
    (thought: string) => {
      updateDraftConfig((current) => {
        const providerId = current.modelSelection?.providerId ?? current.provider?.trim();
        const modelId = current.modelSelection?.modelId ?? current.model?.trim();
        if (!providerId || !modelId) return { ...current, thought };
        const reasoningLevel = thought.trim();
        return {
          ...current,
          modelSelection: {
            providerId,
            modelId,
            ...(reasoningLevel
              ? {
                  options: {
                    ...current.modelSelection?.options,
                    reasoningLevel,
                  },
                }
              : {}),
          },
          thought,
        };
      });
    },
    [updateDraftConfig],
  );

  const handleDraftSwitchMode = useCallback(
    (mode: string) => {
      if (mode === "plan" || mode === "plan-off") {
        updateComposerDraft((current) => ({
          ...current,
          mode: current.mode === "plan" ? "build" : (current.mode ?? "build"),
          planEnabled: mode === "plan",
          permissionStateVersion: 2,
          permissionModeSelection: {
            mode: current.mode === "plan" ? "build" : (current.mode ?? "build"),
            planEnabled: mode === "plan",
          },
          initializeFromNewTask: undefined,
        }));
        return;
      }
      // 模式与模型同属当前 scope；不再写全局偏好，避免别的任务反向覆盖。
      const parsed = submissionModeSchema.safeParse(mode);
      if (parsed.success)
        updateComposerDraft((current) => ({
          ...current,
          mode: parsed.data,
          permissionStateVersion: 2,
          permissionModeSelection: { mode: parsed.data, planEnabled: current.planEnabled ?? false },
          initializeFromNewTask: undefined,
        }));
    },
    [updateComposerDraft],
  );

  const keepEditConfigOnExit = useCallback(
    (targetEditScopeId: string) => {
      // 只认当前仍在的 edit scope；ACK 迟到时已离开该 scope，不能改写回到的原草稿。
      if (targetEditScopeId === scopeId && isComposerEditScopeId(scopeId))
        keptEditScopeKeyRef.current = scopeKey;
    },
    [scopeId, scopeKey],
  );

  return {
    modelSelectionRead,
    draftConfig,
    draftConfigRef,
    resolveInitialDraftConfig,
    composerDraft: draft,
    updateComposerContent,
    replaceComposerDraft,
    promoteComposerDraft,
    captureAcceptedModelSelection,
    adoptFallbackModelSelection,
    captureAcceptedPermissionModeSelection,
    handleDraftSelectModel,
    handleDraftSelectThought,
    handleDraftSwitchMode,
    keepEditConfigOnExit,
    observeDraftPermissionGrant,
  };
}

/** 原草稿换入编辑态提交的模型与 mode；Plan、正文仍取原草稿。 */
function withKeptEditConfig(draft: V4ComposerDraft, edit: V4ComposerDraft | null): V4ComposerDraft {
  if (!edit) return draft;
  return {
    ...draft,
    ...(edit.modelSelection ? { modelSelection: edit.modelSelection } : {}),
    ...(edit.mode ? { mode: edit.mode } : {}),
  };
}

/** createSession payload 的草稿 config 片段（无选择时返回空对象，不携带 config 键）。 */
export function buildDraftCreateConfigPayload(
  draftConfig: Partial<SessionConfigState>,
  appFollowupMode?: SessionConfigState["followupMode"] | null,
): { config?: Partial<SessionConfigState> } {
  const config: ComposerDraftConfig = { ...draftConfig };
  delete config.permissionModeSelection;
  if (appFollowupMode) {
    config.followupMode = appFollowupMode;
  }
  return Object.keys(config).length > 0 ? { config } : {};
}
