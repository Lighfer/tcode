import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.js";
import { ToastProvider } from "./components/Toast.js";
import { I18nProvider } from "./i18n/index.js";
import { applyTheme } from "./theme.js";
import "./styles/tokens.css";
import "./styles/layout.css";
import "./styles/components.css";
import "./styles/terminals.css";
import "./styles/business-forms.css";
import "./styles/model-selection.css";
import "./styles/content-pages.css";
import "./styles/operations.css";
import "./styles/usage.css";

// 管理台固定亮色，首次渲染前同步标记，旧偏好不再产生短暂深色页面。
applyTheme();

const container = document.getElementById("root");
if (!container) throw new Error("缺少挂载节点 #root");

createRoot(container).render(
  <StrictMode>
    <I18nProvider>
      <ToastProvider>
        <App />
      </ToastProvider>
    </I18nProvider>
  </StrictMode>,
);
