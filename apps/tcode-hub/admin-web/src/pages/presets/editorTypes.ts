import type { ProbeModel, ProviderPresetApiType } from "../../api/types.js";
import type { ModelParameters, ParameterItem } from "../../lib/modelRules/parameters.js";

/**
 * 参数编辑器各分区共用的数据与操作。
 * `edit` 传入想改的字段，与默认值是否不同由编辑器统一计算，分区不需要关心覆盖值的存储方式。
 */
export interface EditorContext {
  readonly apiType: ProviderPresetApiType;
  /** 客户端内置规则给出的默认参数。 */
  readonly builtin: ModelParameters;
  /** 默认参数叠加修改后实际生效的参数。 */
  readonly effective: ModelParameters;
  /** 与默认值不同的条目。 */
  readonly modified: ReadonlySet<ParameterItem>;
  /** 客户端对未识别模型使用的通用思考写法，用来识别当前写法。 */
  readonly genericThinkingMap: string;
  /** 测试连接时上游报告的该模型的容量数据；没有测试或上游没报告时为 undefined。 */
  readonly upstream: ProbeModel | undefined;
  readonly edit: (patch: Partial<ModelParameters>) => void;
  readonly restore: (item: ParameterItem) => void;
}
