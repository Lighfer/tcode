import { App, Button, Input, Select, Space } from "antd";
import { useState } from "react";
import { parseSharedUiRecommendations } from "../../../../src/contract.js";
import { api } from "../../api/endpoints.js";
import type { ConfigState } from "../../api/types.js";
import { SettingRow } from "../../components/SettingRow.js";
import { FormDrawer } from "../../components/FormDrawer.js";
import { Field } from "../../components/Field.js";
import { useAction } from "../../hooks/useAction.js";
import { useAsync } from "../../hooks/useAsync.js";
import { useConfirm } from "../../components/ConfirmProvider.js";
import { pluginChoices } from "../../lib/sharedClientConfigForm.js";

const KEY = "uiPluginRecommendations";
type Recommendation = { pluginId: string; surfaceId: string };

/** 推荐只维护共享列表草稿，个人启停与实际可用面板仍由客户端拥有。 */
export function UiRecommendationsRow({
  config,
  onChanged,
}: {
  config: ConfigState;
  onChanged: () => void;
}) {
  const [editing, setEditing] = useState(false),
    { message } = App.useApp(),
    confirm = useConfirm();
  const current = config.overrides[KEY];
  const reset = () =>
    confirm({
      title: "清除插件推荐",
      content: "恢复为空推荐列表，个人已安装入口与启停保持原值。",
      okText: "恢复默认",
      onConfirm: async () => {
        await api.unsetConfig(KEY);
        onChanged();
      },
    });
  return (
    <>
      <SettingRow
        title="插件启动区推荐"
        description="为公开插件指定推荐面板，不安装或启用个人插件。"
        facts={[
          {
            label: "当前",
            value: Array.isArray(current)
              ? `${current.length}项`
              : current === undefined
                ? "默认无推荐"
                : "已有配置需要核对",
          },
          { label: "生效", value: "客户端下一次刷新共享配置时应用" },
        ]}
      >
        {current !== undefined ? <Button onClick={reset}>恢复默认</Button> : null}
        <Button onClick={() => setEditing(true)}>配置</Button>
      </SettingRow>
      {editing ? (
        <RecommendationsDrawer
          value={current}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            onChanged();
            message.success("插件推荐已保存");
          }}
        />
      ) : null}
    </>
  );
}

/** 抽屉打开时读取公开目录；保存失败保留原草稿，关闭不写入配置。 */
function RecommendationsDrawer({
  value,
  onClose,
  onSaved,
}: {
  value: unknown;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { busy, run } = useAction(),
    catalog = useAsync(api.sharedConfigOptions);
  const [initial] = useState(() => {
    try {
      return { items: parseSharedUiRecommendations(value ?? []), error: null };
    } catch {
      return { items: [] as Recommendation[], error: "已有推荐配置无法解析，请先核对或恢复默认。" };
    }
  });
  const [items, setItems] = useState(initial.items),
    [problem, setProblem] = useState<string | null>(initial.error);
  const choices = pluginChoices(catalog.data?.plugins ?? []).map((item) => ({
    value: item.id,
    label: item.name,
  }));
  for (const item of items)
    if (item.pluginId && !choices.some((choice) => choice.value === item.pluginId))
      choices.push({ value: item.pluginId, label: item.pluginId });
  const update = (index: number, patch: Partial<Recommendation>) =>
    setItems((previous) => previous.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  const move = (index: number, delta: number) =>
    setItems((previous) => {
      const result = [...previous],
        target = index + delta;
      if (target < 0 || target >= result.length) return previous;
      [result[index], result[target]] = [result[target]!, result[index]!];
      return result;
    });
  const save = async () => {
    try {
      const parsed = parseSharedUiRecommendations(items);
      const saved = await run(() => api.setConfig(KEY, parsed), setProblem);
      if (saved) onSaved();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "推荐配置不正确");
    }
  };
  return (
    <FormDrawer
      open
      title="插件启动区推荐"
      onClose={onClose}
      onSubmit={() => void save()}
      saving={busy}
      error={problem}
      submitDisabled={Boolean(initial.error)}
    >
      {items.map((item, index) => (
        <div key={index} className="form-section">
          <Field label={`插件 ${index + 1}`} required>
            {(id, aria) => (
              <Select
                id={id}
                {...aria}
                showSearch
                optionFilterProp="label"
                style={{ width: "100%" }}
                options={choices}
                value={item.pluginId || undefined}
                loading={catalog.loading}
                onChange={(pluginId) => update(index, { pluginId })}
              />
            )}
          </Field>
          <Field label="面板标识" required>
            {(id, aria) => (
              <Input
                id={id}
                {...aria}
                maxLength={128}
                value={item.surfaceId}
                onChange={(event) => update(index, { surfaceId: event.target.value })}
              />
            )}
          </Field>
          <Space wrap>
            <Button disabled={index === 0} onClick={() => move(index, -1)}>
              上移
            </Button>
            <Button disabled={index === items.length - 1} onClick={() => move(index, 1)}>
              下移
            </Button>
            <Button
              danger
              onClick={() => setItems((previous) => previous.filter((_, i) => i !== index))}
            >
              移除
            </Button>
          </Space>
        </div>
      ))}
      <Button
        disabled={items.length >= 64 || Boolean(initial.error)}
        onClick={() => setItems((previous) => [...previous, { pluginId: "", surfaceId: "" }])}
      >
        添加推荐面板
      </Button>
    </FormDrawer>
  );
}
