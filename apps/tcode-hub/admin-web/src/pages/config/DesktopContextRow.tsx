import { App, Button, Switch } from "antd";
import { useState } from "react";
import { api } from "../../api/endpoints.js";
import type { ConfigState } from "../../api/types.js";
import { useConfirm } from "../../components/ConfirmProvider.js";
import { SettingRow } from "../../components/SettingRow.js";
import { StatusTag } from "../../components/StatusTag.js";
import { useAction } from "../../hooks/useAction.js";
import { buildContextSetting } from "../../lib/contextSetting.js";

const KEY = "desktopContextPrompt";

const isEnabled = (value: unknown): boolean =>
  Boolean(value && typeof value === "object" && (value as { enabled?: unknown }).enabled === true);

interface DesktopContextRowProps {
  config: ConfigState;
  onChanged: () => void;
}

/** 桌面上下文开关：修改只保存在本行的草稿里，保存后才写入 Hub。 */
export function DesktopContextRow({ config, onChanged }: DesktopContextRowProps) {
  const { message } = App.useApp();
  const confirm = useConfirm();
  const { busy, run } = useAction();
  const [draft, setDraft] = useState<boolean | null>(null);

  const current = config.overrides[KEY] ?? config.defaults[KEY];
  const defaultEnabled = isEnabled(config.defaults[KEY]);
  const enabled = isEnabled(current);
  const selected = draft ?? enabled;
  const modified = draft !== null && selected !== enabled;

  const save = async () => {
    const saved = await run(() => api.setConfig(KEY, buildContextSetting(current, selected)));
    if (saved) {
      setDraft(null);
      onChanged();
      message.success("桌面上下文设置已保存");
    }
  };

  const reset = () =>
    confirm({
      title: "恢复桌面上下文默认设置",
      content: `恢复为默认${defaultEnabled ? "启用" : "关闭"}；客户端下一次读取时应用。`,
      okText: "恢复默认",
      onConfirm: async () => {
        await api.unsetConfig(KEY);
        setDraft(null);
        onChanged();
        message.success("已恢复默认设置");
      },
    });

  return (
    <SettingRow
      title={
        <>
          桌面上下文提示词{" "}
          <StatusTag tone={enabled ? "success" : "neutral"}>
            {enabled ? "已启用" : "已关闭"}
          </StatusTag>
        </>
      }
      description="让会话了解当前应用与窗口，帮助模型处理桌面相关任务。"
      facts={[
        { label: "默认", value: defaultEnabled ? "启用" : "关闭" },
        { label: "生效", value: "保存后在客户端下一次读取时应用，已有成功结果最多缓存一小时" },
      ]}
    >
      <Switch
        checked={selected}
        disabled={busy}
        checkedChildren="允许"
        unCheckedChildren="关闭"
        aria-label="允许提供桌面上下文"
        onChange={setDraft}
      />
      {modified ? (
        <>
          <Button disabled={busy} onClick={() => setDraft(null)}>
            取消修改
          </Button>
          <Button type="primary" loading={busy} onClick={() => void save()}>
            保存设置
          </Button>
        </>
      ) : null}
      {Object.hasOwn(config.overrides, KEY) ? (
        <Button disabled={busy} onClick={reset}>
          恢复默认
        </Button>
      ) : null}
    </SettingRow>
  );
}
