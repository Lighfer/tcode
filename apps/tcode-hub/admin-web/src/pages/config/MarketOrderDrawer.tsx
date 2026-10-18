import { Alert, Button, Select } from "antd";
import { useMemo, useState } from "react";
import { parseSharedMarketOrder, type SharedMarketOrder } from "../../../../src/contract.js";
import { api } from "../../api/endpoints.js";
import { Field } from "../../components/Field.js";
import { FormDrawer } from "../../components/FormDrawer.js";
import { FormSection } from "../../components/FormSection.js";
import { useAction } from "../../hooks/useAction.js";
import { useAsync } from "../../hooks/useAsync.js";
import {
  marketDraft,
  pluginChoices,
  PUBLIC_CATEGORY_CHOICES,
} from "../../lib/sharedClientConfigForm.js";
import { OrderedChoices } from "./OrderedChoices.js";

type MarketMode = "code" | "work";
type ModeOrder = NonNullable<SharedMarketOrder["code"]>;

const MODE_OPTIONS = [
  { value: "code", label: "开发界面中的公开目录" },
  { value: "work", label: "办公界面中的公开目录" },
];
const RULE_OPTIONS = [
  { value: "default", label: "沿用客户端默认顺序" },
  { value: "custom", label: "指定分类与插件顺序" },
];

interface MarketOrderDrawerProps {
  /** 当前已保存的 pluginStoreOrder 原值；未配置时为 undefined。 */
  value: unknown;
  onClose: () => void;
  onSaved: () => void;
}

/** 公共市场目录顺序：按开发/办公界面分别排列分类与分类内的插件，未指定部分沿用客户端默认。 */
export function MarketOrderDrawer({ value, onClose, onSaved }: MarketOrderDrawerProps) {
  const { busy, run } = useAction();
  const options = useAsync(api.sharedConfigOptions);
  const [initial] = useState(() => {
    try {
      return marketDraft(value);
    } catch {
      return null;
    }
  });
  const [draft, setDraft] = useState<SharedMarketOrder>(initial ?? {});
  const [mode, setMode] = useState<MarketMode>("code");
  const [category, setCategory] = useState<string | undefined>();
  const [pluginCategory, setPluginCategory] = useState("productivity");
  const [plugin, setPlugin] = useState<string | undefined>();
  const [problem, setProblem] = useState<string | null>(null);

  const choices = useMemo(() => pluginChoices(options.data?.plugins ?? []), [options.data]);
  const categories = useMemo(() => {
    const result = new Map<string, string>(
      PUBLIC_CATEGORY_CHOICES.map((item) => [item.id, item.name]),
    );
    for (const id of [
      ...choices.map((item) => item.category),
      ...Object.values(draft).flatMap((item) => [
        ...(item.categoryOrder ?? []),
        ...Object.keys(item.pluginOrder ?? {}),
      ]),
    ])
      if (!result.has(id)) result.set(id, id);
    return [...result].map(([id, name]) => ({ value: id, label: name }));
  }, [draft, choices]);

  const configured = draft[mode] !== undefined;
  const current: ModeOrder = draft[mode] ?? {};
  const categoryValues = current.categoryOrder ?? [];
  const pluginValues = current.pluginOrder?.[pluginCategory] ?? [];
  const availablePlugins = choices
    .filter((item) => item.category === pluginCategory && !pluginValues.includes(item.id))
    .map((item) => ({ value: item.id, label: item.name }));

  const updateMode = (next: ModeOrder | undefined) => {
    setDraft((previous) => {
      const nextDraft = { ...previous };
      if (next) nextDraft[mode] = next;
      else delete nextDraft[mode];
      return nextDraft;
    });
    setProblem(null);
  };
  const updatePlugins = (values: string[]) =>
    updateMode({ ...current, pluginOrder: { ...current.pluginOrder, [pluginCategory]: values } });

  const submit = async () => {
    let parsed: unknown;
    try {
      parsed = parseSharedMarketOrder(draft);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "市场顺序不正确");
      return;
    }
    const saved = await run(() => api.setConfig("pluginStoreOrder", parsed), setProblem);
    if (saved) onSaved();
  };

  return (
    <FormDrawer
      open
      size={640}
      title="公共市场目录顺序"
      submitText="保存公共市场顺序"
      saving={busy}
      error={problem}
      submitDisabled={!initial || JSON.stringify(draft) === JSON.stringify(initial)}
      onSubmit={() => void submit()}
      onClose={onClose}
    >
      <p className="muted">
        只排列公共市场目录；个人来源、插件安装与启停保持个人管理。未选中的分类和插件继续使用客户端默认顺序。
      </p>
      {initial ? null : (
        <Alert
          className="form-drawer__error"
          type="error"
          showIcon
          title="现有历史配置不能通过当前表单校验，请核对后恢复默认。"
        />
      )}
      <Field label="配置哪种公开目录">
        {(id) => (
          <Select
            id={id}
            value={mode}
            options={MODE_OPTIONS}
            onChange={(next: MarketMode) => {
              setMode(next);
              setCategory(undefined);
              setPlugin(undefined);
            }}
          />
        )}
      </Field>
      <Field label="排序规则">
        {(id) => (
          <Select
            id={id}
            value={configured ? "custom" : "default"}
            options={RULE_OPTIONS}
            onChange={(next: string) => updateMode(next === "custom" ? {} : undefined)}
          />
        )}
      </Field>
      {configured ? (
        <>
          <FormSection title="分类顺序">
            <OrderedChoices
              values={categoryValues}
              name={(id) => categories.find((item) => item.value === id)?.label ?? id}
              onChange={(values) => updateMode({ ...current, categoryOrder: values })}
            />
            <Field label="添加分类" className="field-follow">
              {(id) => (
                <div className="inline-add">
                  <Select
                    id={id}
                    value={category}
                    placeholder="选择分类"
                    options={categories.filter((item) => !categoryValues.includes(item.value))}
                    onChange={setCategory}
                  />
                  <Button
                    disabled={!category}
                    onClick={() => {
                      if (!category) return;
                      updateMode({ ...current, categoryOrder: [...categoryValues, category] });
                      setCategory(undefined);
                    }}
                  >
                    添加分类
                  </Button>
                </div>
              )}
            </Field>
          </FormSection>
          <FormSection title="分类中的插件顺序">
            <Field label="选择插件分类">
              {(id) => (
                <Select
                  id={id}
                  value={pluginCategory}
                  options={categories}
                  onChange={(next: string) => {
                    setPluginCategory(next);
                    setPlugin(undefined);
                  }}
                />
              )}
            </Field>
            <OrderedChoices
              values={pluginValues}
              name={(id) =>
                choices.find((item) => item.id === id)?.name ?? `${id}（当前目录未列出，保留）`
              }
              onChange={updatePlugins}
            />
            {options.error ? (
              <Alert
                type="error"
                showIcon
                title="插件选项读取失败，可保留现有排序或重试。"
                action={
                  <Button size="small" onClick={options.reload}>
                    重新读取选项
                  </Button>
                }
              />
            ) : null}
            <Field label="添加插件" className="field-follow">
              {(id) => (
                <div className="inline-add">
                  <Select
                    id={id}
                    value={plugin}
                    placeholder="选择该分类的公开插件"
                    loading={options.loading}
                    disabled={options.loading}
                    options={availablePlugins}
                    onChange={setPlugin}
                  />
                  <Button
                    disabled={!plugin}
                    onClick={() => {
                      if (!plugin) return;
                      updatePlugins([...pluginValues, plugin]);
                      setPlugin(undefined);
                    }}
                  >
                    添加插件
                  </Button>
                </div>
              )}
            </Field>
          </FormSection>
        </>
      ) : null}
    </FormDrawer>
  );
}
