import "./setup/zodJitless.js";
import { App as AntdApp, ConfigProvider } from "antd";
import zhCN from "antd/locale/zh_CN";
import dayjs from "dayjs";
import "dayjs/locale/zh-cn";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.js";
import { ConfirmProvider } from "./components/ConfirmProvider.js";
import { LoadingOutlined } from "./components/icons.js";
import { useMediaQuery } from "./hooks/useMediaQuery.js";
import { antdReducedMotionTheme, antdTheme } from "./theme/antdTheme.js";
import "./styles/fonts.css";
import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/shell.css";
import "./styles/common.css";
import "./styles/pages.css";
import "./styles/overview.css";
import "./styles/overview-panels.css";
import "./styles/forms.css";
import "./styles/presets.css";
import "./styles/model-editor.css";
import "./styles/upload.css";
import "./styles/terminals.css";
import "./styles/messages.css";

dayjs.locale("zh-cn");

const container = document.getElementById("root");
if (!container) throw new Error("缺少挂载节点 #root");

// antd 默认的按钮加载图标带收起动画：加载状态在动画结束前就结束（接口很快返回）时，
// 图标节点会残留在按钮里，并把 "loading" 混进按钮的可访问名称。改用不带动画的图标。
const BUTTON_CONFIG = { autoInsertSpace: false, loadingIcon: <LoadingOutlined spin /> };

function Root() {
  const reducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  return (
    <ConfigProvider
      locale={zhCN}
      theme={reducedMotion ? antdReducedMotionTheme : antdTheme}
      button={BUTTON_CONFIG}
    >
      <AntdApp>
        <ConfirmProvider>
          <App />
        </ConfirmProvider>
      </AntdApp>
    </ConfigProvider>
  );
}

createRoot(container).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
