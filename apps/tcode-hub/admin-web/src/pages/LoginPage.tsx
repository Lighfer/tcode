import { Alert, Button, Form, Input } from "antd";
import { useState } from "react";
import { ApiError } from "../api/client.js";
import { describeError } from "../api/describeError.js";
import { api } from "../api/endpoints.js";
import { BrandMark } from "../components/shell/BrandMark.js";
import { isPlaintextRemoteOrigin } from "../lib/origin.js";

const DEFAULT_THROTTLE_SECONDS = 60;

function loginFailureMessage(error: unknown): string {
  if (error instanceof ApiError && error.status === 401) return "令牌不正确";
  if (error instanceof ApiError && error.status === 429) {
    return `失败次数过多，请在 ${error.retryAfterSeconds ?? DEFAULT_THROTTLE_SECONDS} 秒后重试`;
  }
  return describeError(error);
}

export function LoginPage({ onLoggedIn }: { onLoggedIn: () => void }) {
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const submit = async () => {
    setBusy(true);
    setMessage(null);
    try {
      await api.login(token);
      onLoggedIn();
    } catch (error) {
      setMessage(loginFailureMessage(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="login">
      <Form className="login__card" layout="vertical" requiredMark={false} onFinish={submit}>
        <h1 className="login__brand">
          <BrandMark size={32} />
          TCode Hub
        </h1>
        <Form.Item
          label="管理令牌"
          htmlFor="admin-token"
          extra="令牌来自部署 Hub 时设置的环境变量 HUB_ADMIN_TOKEN。"
        >
          <Input.Password
            id="admin-token"
            autoFocus
            autoComplete="current-password"
            visibilityToggle={false}
            readOnly={busy}
            value={token}
            onChange={(event) => setToken(event.target.value)}
          />
        </Form.Item>
        {message ? <Alert className="login__alert" type="error" showIcon title={message} /> : null}
        {isPlaintextRemoteOrigin(window.location) ? (
          <Alert
            className="login__alert"
            type="warning"
            showIcon
            title="当前通过 http 访问，令牌与会话会在网络中以明文传输。仅在可信网络内使用，或在 Hub 前部署 TLS 反向代理。"
          />
        ) : null}
        <Button type="primary" htmlType="submit" block loading={busy} disabled={token.length === 0}>
          登录
        </Button>
      </Form>
    </main>
  );
}
