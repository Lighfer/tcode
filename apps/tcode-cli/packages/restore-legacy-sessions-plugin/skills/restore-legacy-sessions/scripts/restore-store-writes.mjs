/** 恢复写入仅接受已构造计划，事务与数据库资源归命令入口持有。 */
import {optionalString,optionalNumber,removeUndefined,messageCompletedAt,buildPartDataList} from "./restore-message-parts.mjs";
const TCODE_PROVIDER="glm";

/** 重复恢复只接受此前恢复的会话；已有普通会话或新增消息不能被旧快照覆盖。 */
export function assertRestoreTargetEditable(taskDb,cliDb,plan) {
  if(!cliDb.prepare("SELECT id FROM session WHERE id=?").get(plan.restoredTaskId))return;
  const row=taskDb.prepare("SELECT meta_json FROM tasks WHERE workspace_key=? AND task_id=?").get(plan.workspaceKey,plan.restoredTaskId);
  let previous;try{previous=JSON.parse(row?.meta_json??"null");}catch{}
  const messages=cliDb.prepare("SELECT id FROM message WHERE session_id=?").all(plan.restoredTaskId);
  if(previous?.restoredTaskId!==plan.restoredTaskId||messages.some(message=>!message.id.startsWith(`msg_legacy_${plan.restoredTaskId}_`)))
    throw new Error("目标已有普通会话或恢复后新增消息，拒绝用旧快照覆盖；请保留现有数据并另选恢复目标。");
}
export function writeTaskIndex(taskDb, plan) {
  const upsertTask = taskDb.prepare(`
    INSERT INTO tasks
      (workspace_key, workspace_path, workspace_identity, task_id, title,
       task_status, provider, mode, model, migration_source, forked_from_task_id,
       created_at, updated_at, unread_at, meta_json, searchable_text)
    VALUES
      (@workspace_key, @workspace_path, @workspace_identity, @task_id, @title,
       @task_status, @provider, @mode, @model, NULL, @forked_from_task_id,
       @created_at, @updated_at, @unread_at, @meta_json, @searchable_text)
    ON CONFLICT(workspace_key, task_id) DO UPDATE SET
      workspace_path = excluded.workspace_path,
      workspace_identity = excluded.workspace_identity,
      title = CASE
        WHEN tasks.title_overridden = 1 THEN tasks.title
        ELSE excluded.title
      END,
      task_status = excluded.task_status,
      provider = excluded.provider,
      mode = excluded.mode,
      model = excluded.model,
      migration_source = NULL,
      forked_from_task_id = excluded.forked_from_task_id,
      created_at = MIN(tasks.created_at, excluded.created_at),
      updated_at = MAX(tasks.updated_at, excluded.updated_at),
      unread_at = tasks.unread_at,
      searchable_text = CASE
        WHEN tasks.updated_at > excluded.updated_at THEN tasks.searchable_text
        ELSE excluded.searchable_text
      END,
      meta_json = excluded.meta_json
  `);

  upsertTask.run({
    workspace_key: plan.workspaceKey,
    workspace_path: plan.workspacePath,
    workspace_identity: plan.workspaceIdentity || null,
    task_id: plan.restoredTaskId,
    title: plan.title,
    task_status: optionalString(plan.meta.status) || null,
    provider: TCODE_PROVIDER,
    mode: plan.mode,
    model: plan.model || null,
    forked_from_task_id: optionalString(plan.meta.forkedFromTaskId) || null,
    created_at: plan.createdAt,
    updated_at: plan.updatedAt,
    unread_at: optionalNumber(plan.meta.unreadAt) ?? null,
    meta_json: plan.metaJson,
    searchable_text: plan.searchableText,
  });
}

export function writeSession(cliDb, plan) {
  const upsertSession = cliDb.prepare(`
    INSERT INTO session
      (id, project_id, workspace_id, slug, directory, path, title, version,
       time_created, time_updated, task_type, title_source, trace_id)
    VALUES
      (@id, @project_id, @workspace_id, @slug, @directory, @path, @title, @version,
       @time_created, @time_updated, @task_type, @title_source, @trace_id)
    ON CONFLICT(id) DO UPDATE SET
      project_id = excluded.project_id,
      workspace_id = excluded.workspace_id,
      slug = excluded.slug,
      directory = excluded.directory,
      path = excluded.path,
      title = CASE
        WHEN session.title_source = 'custom' THEN session.title
        ELSE excluded.title
      END,
      version = excluded.version,
      time_created = MIN(session.time_created, excluded.time_created),
      time_updated = MAX(session.time_updated, excluded.time_updated),
      task_type = excluded.task_type,
      trace_id = COALESCE(session.trace_id, excluded.trace_id)
  `);

  upsertSession.run({
    id: plan.restoredTaskId,
    project_id: plan.projectId,
    // 快照父目录只是历史布局标识，不能作为运行时的工作区身份。
    workspace_id: plan.workspaceIdentity || null,
    slug: plan.restoredTaskId,
    directory: plan.workspacePath,
    path: plan.workspacePath,
    title: plan.title,
    version: "0.14.5",
    time_created: plan.createdAt,
    time_updated: plan.updatedAt,
    task_type: "interactive",
    title_source: "first_input",
    trace_id: plan.traceId,
  });
}

export function writeMessages(cliDb, plan) {
  const insertMessage = cliDb.prepare(`
    INSERT OR REPLACE INTO message
      (id, session_id, time_created, time_updated, data)
    VALUES
      (@id, @session_id, @time_created, @time_updated, @data)
  `);
  const insertPart = cliDb.prepare(`
    INSERT OR REPLACE INTO part
      (id, message_id, session_id, time_created, time_updated, data)
    VALUES
      (@id, @message_id, @session_id, @time_created, @time_updated, @data)
  `);
  const deleteLegacyParts = cliDb.prepare(`
    DELETE FROM part
    WHERE session_id = @session_id AND id LIKE @id_prefix
  `);

  let partCount = 0;
  let latestUserMessageId = "";
  deleteLegacyParts.run({
    session_id: plan.restoredTaskId,
    id_prefix: `part_legacy_${plan.restoredTaskId}_%`,
  });
  for (const [index, message] of plan.messages.entries()) {
    const messageTimestamp = optionalNumber(message.timestamp) ?? plan.updatedAt;
    const completedAt = messageCompletedAt(message, messageTimestamp);
    const messageId = `msg_legacy_${plan.restoredTaskId}_${index}`;
    const role = message.role === "assistant" ? "assistant" : "user";
    const baseMessageData = {
      role,
      time: removeUndefined({
        created: messageTimestamp,
        completed: role === "assistant" ? completedAt : undefined,
      }),
      agent: "tcode-agent",
    };
    // Bugfix: 恢复脚本必须写当前消息契约；继续生成旧消息身份字段会迫使正常读取链依赖 legacy codec，
    // 并让新恢复的数据再次成为待迁移数据。
    const messageData =
      role === "assistant"
        ? {
            ...baseMessageData,
            content: message.content,
            modelId: message.model || plan.model || "unknown",
            providerId: TCODE_PROVIDER,
            mode: plan.mode,
            path: {
              cwd: plan.workspacePath,
              root: plan.workspacePath,
            },
            cost: 0,
            tokens: {
              input: 0,
              output: 0,
              reasoning: 0,
              cache: { read: 0, write: 0 },
            },
            finish: "stop",
            ...(latestUserMessageId ? { parentID: latestUserMessageId } : {}),
            ...(Array.isArray(message.tools) && message.tools.length > 0
              ? {
                  toolCalls: message.tools.map((tool, toolIndex) => ({
                    id: `tool_${messageId}_${toolIndex}`,
                    toolName: tool.title || "",
                    kind: tool.kind || "other",
                    status: tool.status || "completed",
                    input: tool.input || {},
                    output: tool.output || "",
                    ...(tool.raw ? { raw: tool.raw } : {}),
                  })),
                }
              : {}),
            ...(message.characterCount !== undefined
              ? { characterCount: message.characterCount }
              : {}),
            ...(message.turnIndex !== undefined ? { turnIndex: message.turnIndex } : {}),
          }
        : {
            ...baseMessageData,
            content: message.content,
            modelSelection: {
              providerId: TCODE_PROVIDER,
              modelId: message.model || plan.model || "unknown",
            },
            // 旧 Reader 无条件访问 User.model；显式导入绕过普通 Writer，也必须补最小对象防止回滚打不开正文。
            // 不复制模型身份：当前选择只有 modelSelection，旧版允许模型失效但不能读取抛错。
            model: {},
            ...(message.characterCount !== undefined
              ? { characterCount: message.characterCount }
              : {}),
            ...(message.turnIndex !== undefined ? { turnIndex: message.turnIndex } : {}),
          };

    insertMessage.run({
      id: messageId,
      session_id: plan.restoredTaskId,
      time_created: messageTimestamp,
      time_updated: messageTimestamp,
      data: JSON.stringify(removeUndefined(messageData)),
    });

    // Bugfix: 详情页从 part 表还原可见正文；只有 message.data.content 会出现任务可打开但历史区空白。
    const partDataList = buildPartDataList(message, messageId, messageTimestamp);
    for (const [partIndex, partData] of partDataList.entries()) {
      const partTimestamp = messageTimestamp + partIndex;
      insertPart.run({
        id: `part_legacy_${plan.restoredTaskId}_${String(index).padStart(4, "0")}_${String(
          partIndex,
        ).padStart(4, "0")}`,
        message_id: messageId,
        session_id: plan.restoredTaskId,
        time_created: partTimestamp,
        time_updated: partTimestamp,
        data: JSON.stringify(partData),
      });
      partCount++;
    }

    if (role === "user") {
      latestUserMessageId = messageId;
    }
  }
  return { messageCount: plan.messages.length, partCount };
}

