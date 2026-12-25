import { TID_MCP_FORM_ISOLATION_SWITCH } from "@tcode/shared";
import { Switch } from "@/components/ui/switch.js";
import { useTCodeIntl } from "@/i18n/IntlProvider.js";

/** MCP 表单的同项目会话共用进程开关，默认关闭时由配置层按 session 处理。 */
export function McpSharedProcessField({
  checked,
  onCheckedChange,
}: {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}) {
  const { intl } = useTCodeIntl();
  return (
    <div className="space-y-1">
      <label className="flex items-center gap-2">
        <Switch
          checked={checked}
          onCheckedChange={onCheckedChange}
          data-testid={TID_MCP_FORM_ISOLATION_SWITCH}
        />
        <span className="text-ui-base font-medium text-foreground-subtle">
          {intl.formatMessage({ id: "settings.mcp.form.shareProcess" })}
        </span>
      </label>
      <p className="text-ui-sm text-foreground-subtle">
        {intl.formatMessage({ id: "settings.mcp.form.shareProcessHint" })}
      </p>
    </div>
  );
}
