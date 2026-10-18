import type { ReactNode } from "react";

interface SettingRowProps {
  title: ReactNode;
  description: string;
  /** 用途之外读者最需要的事实，例如默认值、生效时机、当前取值。 */
  facts: readonly { readonly label: string; readonly value: ReactNode }[];
  /** 右侧操作区：开关、保存、恢复默认、配置入口等。 */
  children: ReactNode;
}

/** 设置行：左侧是用途与事实，右侧是操作；一行一个设置项，行与行之间用分隔线隔开。 */
export function SettingRow({ title, description, facts, children }: SettingRowProps) {
  return (
    <div className="setting-row">
      <div className="setting-row__main">
        <h3 className="setting-row__title">{title}</h3>
        <p className="setting-row__description">{description}</p>
        <dl className="setting-row__facts">
          {facts.map((fact) => (
            <div key={fact.label} className="setting-row__fact">
              <dt>{fact.label}</dt>
              <dd className="wrap-anywhere">{fact.value}</dd>
            </div>
          ))}
        </dl>
      </div>
      <div className="setting-row__controls">{children}</div>
    </div>
  );
}
