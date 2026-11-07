import { useMemo } from "react";
import { useTCodeIntl } from "@/i18n/IntlProvider.js";
import { summarizePermissionInput } from "./permissionInputFields.js";

/**
 * 没有专用展示的工具在确认卡片里的入参摘要：参数名在上，值在下；
 * 多行文本（补丁、脚本）保留换行并限制高度，避免撑开确认区。
 */
export function PermissionInputSummary({ input }: { input: unknown }) {
  const { intl } = useTCodeIntl();
  const fields = useMemo(() => summarizePermissionInput(input), [input]);

  if (fields.length === 0) return null;

  return (
    <dl className="mt-1 flex flex-col gap-2 rounded-xl bg-surface px-4 py-3 text-ui-xs">
      {fields.map((field, index) => (
        <div key={`${field.key}:${index}`} className="flex min-w-0 flex-col gap-0.5">
          {field.key ? <dt className="text-foreground-subtle">{field.key}</dt> : null}
          <dd className="min-w-0">
            <pre
              className={
                field.multiline
                  ? "max-h-50 overflow-auto whitespace-pre-wrap break-words font-mono text-foreground"
                  : "whitespace-pre-wrap break-words font-mono text-foreground"
              }
            >
              {field.value}
            </pre>
            {field.truncatedFrom !== undefined ? (
              <span className="text-foreground-subtle">
                {intl.formatMessage(
                  { id: "chat.permission.inputTruncated" },
                  { count: field.truncatedFrom },
                )}
              </span>
            ) : null}
          </dd>
        </div>
      ))}
    </dl>
  );
}
