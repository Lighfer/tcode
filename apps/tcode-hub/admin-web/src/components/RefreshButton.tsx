import { ReloadOutlined } from "./icons.js";
import { Button } from "antd";

/** 页头与工具栏通用的刷新按钮；加载中显示转圈并禁止重复点击。 */
export function RefreshButton({ loading, onClick }: { loading: boolean; onClick: () => void }) {
  return (
    <Button icon={<ReloadOutlined />} loading={loading} onClick={onClick}>
      刷新
    </Button>
  );
}
