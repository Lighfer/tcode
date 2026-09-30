import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.js";
import { ToastProvider } from "./components/Toast.js";
import { I18nProvider } from "./i18n/index.js";
import { applyTheme, readStoredThemeMode } from "./theme.js";
import "./styles/tokens.css";
import "./styles/layout.css";
import "./styles/components.css";

// 首次渲染前先应用主题，避免深色偏好下先闪出浅色页面。
applyTheme(readStoredThemeMode());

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
