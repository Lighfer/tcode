import { useMemo } from "react";
import { previewThinking, type ThinkingConfig } from "../../lib/modelRules/thinking.js";

/** 逐档位列出客户端实际发给上游的请求片段，所见即所得；表达式有误时给出原因。 */
export function ThinkingPreview({ config }: { config: ThinkingConfig }) {
  const rows = useMemo(() => previewThinking(config), [config]);
  return (
    <table className="thinking-preview">
      <caption>实际发给上游的请求片段</caption>
      <thead>
        <tr>
          <th scope="col">档位</th>
          <th scope="col">请求中追加的字段</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.level}>
            <th scope="row">{row.label}</th>
            <td>
              {row.request === null ? (
                <span className="thinking-preview__error">{row.error}</span>
              ) : row.request === "{}" ? (
                <span className="muted">不追加任何字段</span>
              ) : (
                <code className="mono wrap-anywhere">{row.request}</code>
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
