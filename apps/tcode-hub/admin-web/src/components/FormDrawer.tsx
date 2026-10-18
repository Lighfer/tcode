import { Alert, Button, Drawer, Form, Space } from "antd";
import { useEffect, useId, useLayoutEffect, useRef, type ReactNode } from "react";
import { flushSync } from "react-dom";

const FOCUSABLE =
  'input:not([disabled]), textarea:not([disabled]), button:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** 把焦点移到表单里第一个标记为无效的控件；组合控件（如分段控件）落在其中第一个可操作的元素上。 */
function focusFirstInvalid(form: HTMLElement) {
  const invalid = form.querySelector<HTMLElement>('[aria-invalid="true"]');
  const target = invalid?.matches(FOCUSABLE)
    ? invalid
    : invalid?.querySelector<HTMLElement>(FOCUSABLE);
  target?.focus();
}

interface FormDrawerProps {
  open: boolean;
  title: string;
  /** 提交按钮文字，缺省为「保存」。 */
  submitText?: string;
  /** 关闭按钮文字，缺省为「取消」；表单提交后仍保持打开的场景可改为「完成」。 */
  cancelText?: string;
  /** 提交进行中：不可关闭、不可重复提交。 */
  saving?: boolean;
  /** 无法定位到某个字段的失败原因（服务端返回、跨条目校验），常驻在抽屉顶部，草稿保持不变；字段级校验用 `Field` 的 `error`。 */
  error?: string | null;
  size?: number;
  /** 附加到抽屉根节点的类名，供个别抽屉微调内部布局（例如两栏各自滚动）。 */
  className?: string;
  submitDisabled?: boolean;
  /** 只读详情：没有提交按钮，底部只有「关闭」。 */
  readOnly?: boolean;
  onSubmit?: () => void;
  onClose: () => void;
  children: ReactNode;
}

/**
 * 抽屉关闭后把焦点还给打开它的控件，键盘用户不会丢失位置。
 * antd 只在退出动画结束时归还焦点；但宿主在关闭时直接卸载抽屉，或常驻抽屉在进入动画
 * 结束（antd 的 motionDeadline，约 500ms）之前就被关闭时，destroyOnHidden 会让抽屉立即卸载，
 * 没有退出动画，焦点随之落到 body。因此关闭时检查焦点：已经丢失才由这里归还；
 * 抽屉仍在退出动画里时焦点还在抽屉内，交给 antd 在动画结束后归还，这样它排在确认弹窗等叠层的归还之后。
 */
function useRestoreFocusOnClose(open: boolean) {
  const triggerRef = useRef<HTMLElement | null>(null);
  // 布局阶段早于 antd 把焦点移进抽屉的副作用，此时的焦点元素就是打开抽屉的控件。
  useLayoutEffect(() => {
    const active = document.activeElement;
    if (open)
      triggerRef.current =
        active instanceof HTMLElement && active !== document.body ? active : null;
  }, [open]);
  useEffect(() => {
    if (!open) return;
    return () => {
      const trigger = triggerRef.current;
      const focusLost = !document.activeElement || document.activeElement === document.body;
      if (focusLost && trigger?.isConnected) trigger.focus({ preventScroll: true });
    };
  }, [open]);
}

/**
 * 新建与编辑使用的右侧抽屉。表单内容放在 `<form>` 内，底部固定的提交按钮通过
 * `form` 属性与之关联，因此在单行输入框里按回车即可提交。
 */
export function FormDrawer({
  open,
  title,
  submitText = "保存",
  cancelText = "取消",
  saving = false,
  error = null,
  size = 560,
  className,
  submitDisabled = false,
  readOnly = false,
  onSubmit,
  onClose,
  children,
}: FormDrawerProps) {
  const formId = useId();
  const formRef = useRef<HTMLFormElement>(null);
  useRestoreFocusOnClose(open);
  return (
    <Drawer
      rootClassName={className ? `form-drawer ${className}` : "form-drawer"}
      open={open}
      title={title}
      size={size}
      destroyOnHidden
      closable={!saving}
      keyboard={!saving}
      // 编辑中的草稿不因误点遮罩而丢失；只读详情可以点遮罩关闭。
      mask={{ closable: readOnly && !saving }}
      onClose={onClose}
      footer={
        <Space>
          <Button disabled={saving} onClick={onClose}>
            {readOnly ? "关闭" : cancelText}
          </Button>
          {readOnly ? null : (
            <Button
              type="primary"
              htmlType="submit"
              form={formId}
              loading={saving}
              disabled={submitDisabled}
            >
              {submitText}
            </Button>
          )}
        </Space>
      }
    >
      {error ? <Alert className="form-drawer__error" type="error" showIcon title={error} /> : null}
      <form
        ref={formRef}
        id={formId}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (saving) return;
          // 校验在提交处理里同步完成：先让无效标记渲染到页面上，再把焦点移到第一个无效控件。
          flushSync(() => onSubmit?.());
          if (formRef.current) focusFirstInvalid(formRef.current);
        }}
      >
        {/* 外层已是 form 元素，antd 的 Form 只提供纵向布局与禁用状态，不再渲染 form。 */}
        <Form component={false} layout="vertical" disabled={saving}>
          {children}
        </Form>
      </form>
    </Drawer>
  );
}
