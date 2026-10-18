import { App, Button } from "antd";
import { useState } from "react";
import { api } from "../../api/endpoints.js";
import type { ConfigState } from "../../api/types.js";
import { useConfirm } from "../../components/ConfirmProvider.js";
import { SettingRow } from "../../components/SettingRow.js";
import { StatusTag } from "../../components/StatusTag.js";
import { describeMarketOrder } from "../../lib/sharedClientConfigForm.js";
import { MarketOrderDrawer } from "./MarketOrderDrawer.js";

const KEY = "pluginStoreOrder";

interface MarketOrderRowProps {
  config: ConfigState;
  onChanged: () => void;
}

/** 公共市场目录顺序：摘要加「配置」入口，具体排序在抽屉里完成。 */
export function MarketOrderRow({ config, onChanged }: MarketOrderRowProps) {
  const { message } = App.useApp();
  const confirm = useConfirm();
  const [editing, setEditing] = useState(false);
  const configured = Object.hasOwn(config.overrides, KEY);

  const reset = () =>
    confirm({
      title: "恢复公共市场默认顺序",
      content: "移除此共享项；个人设置与资源保持原值。客户端下一次读取时生效。",
      okText: "恢复默认",
      onConfirm: async () => {
        await api.unsetConfig(KEY);
        onChanged();
        message.success("已恢复默认顺序");
      },
    });

  return (
    <>
      <SettingRow
        title={
          <>
            公共市场目录顺序{" "}
            <StatusTag tone={configured ? "success" : "neutral"}>
              {configured ? "已自定义" : "默认顺序"}
            </StatusTag>
          </>
        }
        description="调整公开目录的分类与插件展示顺序，不改变个人来源、安装或启停。"
        facts={[
          { label: "当前", value: describeMarketOrder(config.overrides[KEY]) },
          { label: "生效", value: "客户端打开市场或手动刷新时读取；成功结果缓存三十秒" },
        ]}
      >
        {configured ? <Button onClick={reset}>恢复默认</Button> : null}
        <Button onClick={() => setEditing(true)}>配置</Button>
      </SettingRow>
      {editing ? (
        <MarketOrderDrawer
          value={config.overrides[KEY]}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            onChanged();
            message.success("公共市场顺序已保存");
          }}
        />
      ) : null}
    </>
  );
}
