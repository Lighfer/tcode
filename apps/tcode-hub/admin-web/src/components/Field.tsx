import { Form, type FormItemProps } from "antd";
import { useId, type ReactNode } from "react";

/** 校验未通过时传给控件的无障碍属性：标记无效，并关联下方的错误文字。 */
export interface FieldAria {
  "aria-invalid"?: true;
  "aria-describedby"?: string;
}

type FieldProps = Omit<FormItemProps, "children" | "htmlFor" | "validateStatus" | "help"> & {
  /** 指定控件 id，用于需要稳定 id 的表单；缺省时自动生成。 */
  id?: string;
  /** 校验未通过的原因；显示在控件下方，并通过无障碍属性与控件关联。 */
  error?: string | null;
  /** 接收控件应使用的 id 与无障碍属性；标签通过 id 与控件关联，点击标签或读屏都能定位到控件。 */
  children: (id: string, aria: FieldAria) => ReactNode;
};

const VALID: FieldAria = {};

/** 表单项：标签、说明、校验提示与控件的统一外壳。 */
export function Field({ children, error, id: fixedId, ...itemProps }: FieldProps) {
  const generatedId = useId();
  const id = fixedId ?? generatedId;
  const errorId = `${id}-error`;
  const aria: FieldAria = error ? { "aria-invalid": true, "aria-describedby": errorId } : VALID;
  return (
    <Form.Item
      {...itemProps}
      htmlFor={id}
      {...(error
        ? { validateStatus: "error" as const, help: <span id={errorId}>{error}</span> }
        : {})}
    >
      {children(id, aria)}
    </Form.Item>
  );
}
