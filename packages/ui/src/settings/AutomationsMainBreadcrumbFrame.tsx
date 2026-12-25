import { useState, type ReactNode } from "react";
import { cn } from "@/components/lib/utils.js";
import { DesktopWindowControls } from "@/DesktopWindowControls.js";
import { WorkspaceHelpMenuButton } from "@/WorkspaceHelpMenuButton.js";
import {
  SettingsBreadcrumbProvider,
  SettingsHeaderBreadcrumb,
  type SettingsBreadcrumbItem,
} from "@/settings/SettingsHeaderBreadcrumb.js";

/**
 * 工作区 Automations 不经过 SettingsPage，编辑页的面包屑上报需要 Provider 接收，
 * 桌面顶栏还需要补齐拖拽区、帮助入口和 Windows/Linux 自绘窗口按钮。
 */
export function AutomationsMainBreadcrumbFrame({
  ariaLabel,
  children,
  isDesktop,
  leadingInsetClassName,
  sectionLabel,
  showWindowControls,
}: {
  ariaLabel: string;
  children: ReactNode;
  isDesktop: boolean;
  /** 侧栏收起时让出左上角浮层的留白，由 WorkspaceShellLayout 注入。 */
  leadingInsetClassName: string | false;
  sectionLabel: string;
  /** Windows/Linux 自绘窗控平台为 true，由 WorkspaceShellLayout 注入。 */
  showWindowControls: boolean;
}) {
  const [items, setItems] = useState<readonly SettingsBreadcrumbItem[]>([]);

  return (
    <SettingsBreadcrumbProvider onItemsChange={setItems} sectionLabel={sectionLabel}>
      <div className="flex min-h-0 flex-1 flex-col">
        {isDesktop ? (
          <div
            className={cn(
              "flex h-12 shrink-0 items-center [app-region:drag]",
              leadingInsetClassName,
            )}
            data-testid="automations-main-drag-region"
          >
            <div className="flex h-full min-w-0 flex-1">
              <SettingsHeaderBreadcrumb ariaLabel={ariaLabel} items={items} />
            </div>
            <div className="flex shrink-0 items-center gap-0.5 pr-2 [app-region:no-drag]">
              <WorkspaceHelpMenuButton isDesktop={isDesktop} />
              {showWindowControls ? <DesktopWindowControls /> : null}
            </div>
          </div>
        ) : null}
        {children}
      </div>
    </SettingsBreadcrumbProvider>
  );
}
