import { ArrowDownOutlined, ArrowUpOutlined, CloseOutlined } from "../../components/icons.js";
import { Button } from "antd";
import { moveChoice } from "../../lib/sharedClientConfigForm.js";

interface OrderedChoicesProps {
  values: readonly string[];
  /** 值对应的显示名。 */
  name: (value: string) => string;
  onChange: (values: string[]) => void;
}

/** 有序列表：每项可上移、下移或移除；顺序即写入配置的顺序。 */
export function OrderedChoices({ values, name, onChange }: OrderedChoicesProps) {
  if (values.length === 0) return <p className="muted">尚未指定，沿用客户端默认顺序。</p>;
  return (
    <ol className="ordered-list">
      {values.map((value, index) => (
        <li key={value} className="ordered-list__item">
          <span className="ordered-list__label wrap-anywhere">
            {index + 1}. {name(value)}
          </span>
          <span className="ordered-list__actions">
            <Button
              type="text"
              size="small"
              icon={<ArrowUpOutlined />}
              disabled={index === 0}
              aria-label={`上移${name(value)}`}
              onClick={() => onChange(moveChoice(values, index, -1))}
            />
            <Button
              type="text"
              size="small"
              icon={<ArrowDownOutlined />}
              disabled={index === values.length - 1}
              aria-label={`下移${name(value)}`}
              onClick={() => onChange(moveChoice(values, index, 1))}
            />
            <Button
              type="text"
              size="small"
              icon={<CloseOutlined />}
              aria-label={`移除${name(value)}`}
              onClick={() => onChange(values.filter((item) => item !== value))}
            />
          </span>
        </li>
      ))}
    </ol>
  );
}
