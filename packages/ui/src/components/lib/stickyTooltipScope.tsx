import {
  createContext,
  useContext,
  useState,
  type ComponentProps,
  type ReactNode,
  type RefObject,
} from "react";
import { Tooltip as TooltipPrimitive } from "radix-ui";

type ScrollerRef = RefObject<HTMLElement | null>;

// 作用域内没有声明滚动容器时使用的占位引用：current 恒为 null，不会否决任何 scroll。
// 保持引用稳定，避免作用域每次渲染都让其中所有提示重新渲染。
const INACTIVE_SCROLLER_REF: ScrollerRef = { current: null };

// null 表示不在任何作用域内，提示保持 Radix 默认行为。
const StickyTooltipScopeContext = createContext<ScrollerRef | null>(null);

/**
 * 吸底提示作用域。
 *
 * 吸底（sticky）元素相对视口的位置不随所在滚动容器的滚动而变化，但 Radix Tooltip 会在
 * window 捕获阶段监听 scroll，只要事件目标包含触发器就关闭提示。时间线在生成期间每次提交
 * 内容都会补发合成 scroll，吸底区里的提示因此一显示就被关掉。
 *
 * 作用域内的提示忽略「声明的滚动容器自身」的 scroll 关闭；指针离开、失焦、Esc、点击、
 * 其他祖先的滚动等关闭来源不受影响。不传 scrollerRef 时作用域不否决任何关闭。
 * 多层作用域取最近的一层。
 */
export function StickyTooltipScope({
  scrollerRef,
  children,
}: {
  scrollerRef?: ScrollerRef;
  children: ReactNode;
}) {
  return (
    <StickyTooltipScopeContext.Provider value={scrollerRef ?? INACTIVE_SCROLLER_REF}>
      {children}
    </StickyTooltipScopeContext.Provider>
  );
}

/** 返回最近一层作用域声明的滚动容器引用；不在作用域内时返回 null。 */
export function useStickyScrollerRef() {
  return useContext(StickyTooltipScopeContext);
}

/**
 * 当前正在派发的事件是否是该元素自身的 scroll。
 *
 * Radix 在 window 捕获阶段的 scroll 监听里同步调用关闭回调，且不传递触发它的事件；
 * 此时 window.event 就是正在派发的那个 scroll，是回调内唯一能确认关闭来源的渠道。
 */
function isScrollOf(scroller: HTMLElement | null) {
  const event = window.event;
  return scroller !== null && event?.type === "scroll" && event.target === scroller;
}

/**
 * 作用域内使用的 Tooltip 根节点：以受控方式包装 Radix Tooltip，在关闭回调里否决
 * 声明的滚动容器触发的关闭。被否决的关闭不更新状态，也不通知消费者的 onOpenChange。
 * open / defaultOpen / onOpenChange 的语义与 Radix 保持一致。
 */
export function StickyTooltip({
  scrollerRef,
  open,
  defaultOpen = false,
  onOpenChange,
  ...props
}: ComponentProps<typeof TooltipPrimitive.Root> & { scrollerRef: ScrollerRef }) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(defaultOpen);
  const isControlled = open !== undefined;

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen && isScrollOf(scrollerRef.current)) return;
    if (!isControlled) setUncontrolledOpen(nextOpen);
    onOpenChange?.(nextOpen);
  };

  return (
    <TooltipPrimitive.Root
      data-slot="tooltip"
      open={isControlled ? open : uncontrolledOpen}
      onOpenChange={handleOpenChange}
      {...props}
    />
  );
}
