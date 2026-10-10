import { useMemo, useState, type FormEvent } from "react";
import { api } from "../api/endpoints.js";
import { Notice } from "../components/ui.js";
import { useAsync } from "../hooks/useAsync.js";
import {
  marketDraft,
  pluginChoices,
  PUBLIC_CATEGORY_CHOICES,
} from "../lib/sharedClientConfigForm.js";
import { parseSharedMarketOrder, type SharedMarketOrder } from "../../../src/contract.js";
import { OrderedSharedChoices } from "./OrderedSharedChoices.js";

export function SharedMarketOrderEditor({
  value,
  busy,
  onCancel,
  onSave,
}: {
  value: unknown;
  busy: boolean;
  onCancel(): void;
  onSave(value: unknown, report: (message: string) => void): Promise<void>;
}) {
  const options = useAsync(api.sharedConfigOptions);
  const [initial] = useState(() => {
    try {
      return marketDraft(value);
    } catch {
      return null;
    }
  });
  const [draft, setDraft] = useState<SharedMarketOrder>(initial ?? {});
  const [mode, setMode] = useState<"code" | "work">("code");
  const [category, setCategory] = useState<string>("");
  const [pluginCategory, setPluginCategory] = useState<string>("productivity");
  const [plugin, setPlugin] = useState<string>("");
  const [problem, setProblem] = useState("");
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
    return [...result].map(([id, name]) => ({ id, name }));
  }, [draft, choices]);
  const configured = draft[mode] !== undefined;
  const current = draft[mode] ?? {};
  const categoryValues = current.categoryOrder ?? [];
  const pluginValues = current.pluginOrder?.[pluginCategory] ?? [];
  const availablePlugins = choices.filter(
    (item) => item.category === pluginCategory && !pluginValues.includes(item.id),
  );
  const updateMode = (next: NonNullable<SharedMarketOrder["code"]> | undefined) => {
    setDraft((value) => {
      const nextDraft = { ...value };
      if (next) nextDraft[mode] = next;
      else delete nextDraft[mode];
      return nextDraft;
    });
    setProblem("");
  };
  const updatePlugins = (values: string[]) =>
    updateMode({ ...current, pluginOrder: { ...current.pluginOrder, [pluginCategory]: values } });
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    try {
      await onSave(parseSharedMarketOrder(draft), setProblem);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "市场顺序不正确");
    }
  };
  return (
    <form className="business-form" onSubmit={submit}>
      <p className="field__hint">
        只排列公共市场目录；个人来源、插件安装与启停保持个人管理。未选中的分类和插件继续使用客户端默认顺序。
      </p>
      {!initial ? (
        <Notice tone="danger">现有历史配置不能通过当前表单校验，请核对后重置此项。</Notice>
      ) : null}
      <label className="field">
        <span className="field__label">配置哪种公开目录</span>
        <select
          className="input"
          value={mode}
          disabled={busy}
          onChange={(event) => {
            setMode(event.target.value as "code" | "work");
            setCategory("");
            setPlugin("");
          }}
        >
          <option value="code">开发界面中的公开目录</option>
          <option value="work">办公界面中的公开目录</option>
        </select>
      </label>
      <label className="field">
        <span className="field__label">排序规则</span>
        <select
          className="input"
          value={configured ? "custom" : "default"}
          disabled={busy}
          onChange={(event) => updateMode(event.target.value === "custom" ? {} : undefined)}
        >
          <option value="default">沿用客户端默认顺序</option>
          <option value="custom">指定分类与插件顺序</option>
        </select>
      </label>
      {configured ? (
        <>
          <section className="form-section">
            <div className="form-section__heading">
              <h3>分类顺序</h3>
            </div>
            <OrderedSharedChoices
              values={categoryValues}
              name={(id) => categories.find((item) => item.id === id)?.name ?? id}
              disabled={busy}
              onChange={(values) => updateMode({ ...current, categoryOrder: values })}
            />
            <div className="shared-order-add">
              <select
                className="input"
                aria-label="加入分类顺序"
                value={category}
                disabled={busy}
                onChange={(event) => setCategory(event.target.value)}
              >
                <option value="">选择分类</option>
                {categories
                  .filter((item) => !categoryValues.includes(item.id))
                  .map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
              </select>
              <button
                type="button"
                className="btn"
                disabled={busy || !category}
                onClick={() => {
                  updateMode({ ...current, categoryOrder: [...categoryValues, category] });
                  setCategory("");
                }}
              >
                添加分类
              </button>
            </div>
          </section>
          <section className="form-section">
            <div className="form-section__heading">
              <h3>分类中的插件顺序</h3>
            </div>
            <label className="field">
              <span className="field__label">选择插件分类</span>
              <select
                className="input"
                value={pluginCategory}
                disabled={busy}
                onChange={(event) => {
                  setPluginCategory(event.target.value);
                  setPlugin("");
                }}
              >
                {categories.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </label>
            <OrderedSharedChoices
              values={pluginValues}
              name={(id) =>
                choices.find((item) => item.id === id)?.name ?? `${id}（当前目录未列出，保留）`
              }
              disabled={busy}
              onChange={updatePlugins}
            />
            {options.error ? (
              <Notice tone="danger">
                插件选项读取失败，可保留现有排序或重试。
                <button type="button" className="btn" onClick={options.reload}>
                  重新读取选项
                </button>
              </Notice>
            ) : null}
            <div className="shared-order-add">
              <select
                className="input"
                aria-label="加入插件顺序"
                value={plugin}
                disabled={busy || options.loading}
                onChange={(event) => setPlugin(event.target.value)}
              >
                <option value="">选择该分类的公开插件</option>
                {availablePlugins.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="btn"
                disabled={busy || !plugin}
                onClick={() => {
                  updatePlugins([...pluginValues, plugin]);
                  setPlugin("");
                }}
              >
                添加插件
              </button>
            </div>
          </section>
        </>
      ) : null}
      {problem ? <Notice tone="danger">{problem}</Notice> : null}
      <div className="dialog__actions">
        <button className="btn" type="button" disabled={busy} onClick={onCancel}>
          取消
        </button>
        <button
          className="btn btn--primary"
          type="submit"
          disabled={busy || !initial || JSON.stringify(draft) === JSON.stringify(initial)}
        >
          {busy ? "保存中…" : "保存公共市场顺序"}
        </button>
      </div>
    </form>
  );
}
