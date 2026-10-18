import { InputNumber, Switch } from "antd";
import { useId } from "react";
import { ITEM_LABELS, type FlagKey } from "../../lib/modelRules/parameters.js";
import type { EditorContext } from "./editorTypes.js";
import { EditorSection } from "./EditorSection.js";
import { ModifiedMark, ParameterRow } from "./ParameterRow.js";

const MAX_IMAGES_LIMIT = 1000;

const FLAG_CELLS: ReadonlyArray<{ item: FlagKey; hint: string }> = [
  { item: "supportsVideo", hint: "允许在对话中附带视频" },
  { item: "supportsAudio", hint: "允许在对话中附带音频" },
  { item: "supportsPdf", hint: "允许直接附带 PDF 文件" },
  { item: "supportsToolCall", hint: "允许模型调用工具（函数调用）" },
  { item: "supportsJsonSchemaOutput", hint: "支持按 JSON Schema 约束输出" },
  { item: "supportsNativeWebSearch", hint: "模型服务自带联网搜索" },
  { item: "supportsMidConversationSystem", hint: "允许对话中间携带系统消息；服务端不接受时请关闭" },
];

/** 单个开关：左侧开关，中间名称与说明，右侧是否已修改。 */
export function FlagCell({ ctx, item, hint }: { ctx: EditorContext; item: FlagKey; hint: string }) {
  const id = useId();
  return (
    <div className="flag-cell">
      <Switch
        id={id}
        size="small"
        checked={ctx.effective[item]}
        onChange={(checked) => {
          const patch: Partial<Record<FlagKey, boolean>> = { [item]: checked };
          ctx.edit(patch);
        }}
      />
      <div className="flag-cell__text">
        <label htmlFor={id}>{ITEM_LABELS[item]}</label>
        <span className="flag-cell__hint">{hint}</span>
      </div>
      <ModifiedMark ctx={ctx} item={item} />
    </div>
  );
}

/** 输入类型（图片、视频、音频、PDF）与工具调用等能力开关。 */
export function CapabilitySection({ ctx }: { ctx: EditorContext }) {
  const { effective, builtin } = ctx;
  return (
    <EditorSection
      title="能力"
      hint="按模型服务实际支持的能力开启；关闭的能力，客户端不会向该模型发送对应内容。"
    >
      <ParameterRow
        ctx={ctx}
        item="images"
        hint="允许在对话中附带图片"
        defaultText={
          builtin.supportsImage
            ? builtin.maxImages === null
              ? "支持，数量不限"
              : `支持，最多 ${builtin.maxImages} 张`
            : "不支持"
        }
      >
        {(id) => (
          <div className="image-input">
            <Switch
              id={id}
              checked={effective.supportsImage}
              onChange={(supportsImage) =>
                ctx.edit({ supportsImage, maxImages: supportsImage ? effective.maxImages : null })
              }
            />
            {effective.supportsImage ? (
              <span className="image-input__limit">
                单次最多
                <InputNumber
                  min={1}
                  max={MAX_IMAGES_LIMIT}
                  precision={0}
                  placeholder="不限"
                  value={effective.maxImages}
                  aria-label="单次请求的图片数量上限，留空表示不限"
                  onChange={(maxImages) => ctx.edit({ maxImages })}
                />
                张（留空为不限）
              </span>
            ) : null}
          </div>
        )}
      </ParameterRow>
      <div className="flag-grid">
        {FLAG_CELLS.map((cell) => (
          <FlagCell key={cell.item} ctx={ctx} item={cell.item} hint={cell.hint} />
        ))}
      </div>
    </EditorSection>
  );
}
