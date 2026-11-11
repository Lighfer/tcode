/**
 * runner-status.ts 顶到 oxlint max-lines 上限（400 行），把请求 session-type 推断拆到本文件；
 * 公开面仍从 runner-status.ts 导出。
 *
 * session-type 只进入本地状态与遥测事件，不写入任何请求头。发往模型服务商的请求
 * 默认不携带会话、查询、追踪或设备类标识，只保留服务商配置里的静态头与 User-Agent；
 * 唯一例外是发往 Hub 受管模型服务（`hub:` 供应商）的请求，由
 * model-session-identity-headers.ts 附带根会话 ID 与所属项目名。
 */

import type {
  ModelRequestSessionType as ModelRequestSessionTypeValue,
  ResolvedModelApiCallObservation,
} from "@tcode/contracts";
import { ModelApiActorKind, ModelApiOperation, ModelRequestSessionType } from "@tcode/contracts";

export function resolveModelRequestSessionType(
  explicitType: unknown,
  modelCall: Pick<ResolvedModelApiCallObservation, "actorKind" | "operation">,
): ModelRequestSessionTypeValue {
  if (isModelRequestSessionType(explicitType)) return explicitType;
  if (modelCall.operation !== ModelApiOperation.AgentStep) {
    return ModelRequestSessionType.Other;
  }
  if (modelCall.actorKind === ModelApiActorKind.MainAgent) {
    return ModelRequestSessionType.Main;
  }
  if (modelCall.actorKind === ModelApiActorKind.Subagent) {
    return ModelRequestSessionType.Subagent;
  }
  return ModelRequestSessionType.Other;
}

function isModelRequestSessionType(value: unknown): value is ModelRequestSessionTypeValue {
  return (
    value === ModelRequestSessionType.Main ||
    value === ModelRequestSessionType.Subagent ||
    value === ModelRequestSessionType.SideChat ||
    value === ModelRequestSessionType.Other
  );
}
