# 控制提示的悬停与关闭规则

## 行为

`ControlHintTooltip` 是应用内统一的控制提示入口，底层是 Radix Tooltip（`components/ui/tooltip.tsx`），全局共用一个 `TooltipProvider`（`Root.tsx`）。以下两条规则补充 Radix 的默认行为。

### 密集排布的提示不可悬停

- Radix 默认提示内容可悬停：指针离开触发器时会生成指向提示框的宽限区，并把 Provider 级共享标志 `isPointerInTransit` 置位。任何其他触发器的首次 `pointermove` 都被该标志拦截，指针还在宽限区内时打不开；上一个提示也要等指针离开宽限区才会关闭。
- 用量统计「Token 活动」热力图（日 / 周 / 累计）的格子间距约 15px，小于宽限区在格子所在行向外延伸的距离（约 18px）。移到相邻格子后，提示仍停在上一个格子的内容上，要再移出宽限区才会更新。
- 因此热力图的提示开启 `disableHoverableContent`：指针离开触发器立即关闭，不创建宽限区、不置位 `isPointerInTransit`，进入相邻格子后的第一次 `pointermove` 就打开该格子自己的提示。
- `disableHoverableContent` 是 `ControlHintTooltip` 的可选属性，缺省保持内容可悬停（长文本、日志类提示需要把指针移进提示框阅读）。只有提示内容是单行摘要、触发器密集排布时才开启。
- 不可悬停的提示同时不参与命中测试。提示框入场动画（`slide-in-from-bottom-2`，下移 8px）会在 `sideOffset`（2px）之外让提示框盖住触发器上沿约 6px，热力图格子高 13.6px，等于上半部分都在覆盖带内；退场动画（约 180ms）期间提示框还停在上方相邻触发器之上。指针命中提示框会带来两个后果：触发器收到 `pointerleave`，`disableHoverableContent` 下立即关闭，提示一闪而过；被盖住的相邻触发器收不到 `pointermove`，提示不会打开，要等指针再动一下。
- 做法：`ControlHintTooltip` 在 `disableHoverableContent` 时给提示内容加 `data-tcode-tooltip-passthrough="true"`，`styles.css` 对包含该标记的 Radix 包装节点（`[data-radix-popper-content-wrapper]`）设 `pointer-events: none`，内容经继承同样不可命中。只给内容设 `pointer-events: none` 不够：包装节点与内容同尺寸，仍会命中。标记与全局规则必须成对存在。

### 吸底区内的提示不因所在滚动容器滚动而关闭

- Radix 在 `window` 捕获阶段监听 `scroll`，事件目标包含触发器就关闭提示，前提是触发器会随滚动位移。吸底（`position: sticky`）区域相对其滚动容器的视口位置不变，这个前提不成立。
- 会话时间线在每次贴底提交后会补发合成 `scroll`（`ConversationTimeline.notifyScrollObserversAfterCommit`，供虚拟列表、表格粘性偏移、分享选区等消费者同步位置）。生成期间几乎每个流式块一次，捕获阶段的 Radix 监听同样会收到，所以 Composer 吸底区的提示在生成中很快消失，空闲时才能持续显示。
- `StickyTooltipScope` 声明吸底区所在的滚动容器。作用域内的 `Tooltip` 使用 `StickyTooltip` 变体，只忽略「由该滚动容器自身的 `scroll` 事件同步触发的关闭」。
- 其余关闭来源不受影响：指针离开、失焦、Esc、按下或点击触发器、点击外部、另一个提示打开、消费者自己修改 `open`。
- 作用域外的 `Tooltip` 与 Radix 默认行为一致，任意祖先滚动即关闭。作用域传入的滚动容器为空时不生效，同样沿用默认行为。多层作用域取最近的一层。
- 被否决的关闭不会通知消费者的 `onOpenChange`，受控的 `open` 保持为真。取不到当前事件（`window.event` 不可用）时不否决，退回 Radix 默认行为。
- 时间线只在 Composer dock 实际是 sticky 布局时启用作用域。居中空态布局下 dock 随内容流动，沿用 Radix 默认。

## 所有者

- 提示是否打开：Radix Tooltip 根持有。作用域内且消费者未传 `open` 时由 `StickyTooltip` 持有；消费者传入 `open` 时由消费者持有，`StickyTooltip` 只透传。
- 吸底区所在的滚动容器：`ConversationTimeline` 的 `scrollRef`。作用域只持有这个引用，不复制任何状态。
- 合成 `scroll` 的派发：仍由 `ConversationTimeline.notifyScrollObserversAfterCommit` 负责，本规则不改它。
- 热力图提示是否可悬停：`UsageHeatmapCells` 在调用点传 `disableHoverableContent`，`ControlHintTooltip` 透传给 Radix 根，并据此给提示内容打不命中标记。
- 提示框是否参与命中测试：标记由 `ControlHintTooltip` 设置，对应的全局规则由 `styles.css` 持有；业务组件不直接写这两处。

## 事件顺序

```text
生成中，每次贴底提交
  → ConversationTimeline.scrollToBottom 写 scrollTop
  → 微任务内在时间线元素上派发合成 scroll
  → window 捕获阶段 Radix 监听：target 包含触发器 → Tooltip 根 setOpen(false)
  → 受控 onChange 同步调用 StickyTooltip 的 onOpenChange(false)
  → window.event 是目标为该滚动容器的 scroll → 忽略，open 保持为真
指针离开 / 失焦 / Esc / 点击
  → 同一入口 onOpenChange(false)，window.event 不是该容器的 scroll → 放行并关闭
```

```text
指针离开热力图格子 A
  → A 立即关闭，不建宽限区，isPointerInTransit 保持为假
指针在相邻格子 B 上第一次 pointermove
  → B 打开，内容是 B 自己的标题
```

```text
指针在格子上半部分首次进入（提示以带入场动画的状态打开）
  → 提示框下移 8px 盖住格子上沿
  → 提示框不命中，指针仍落在格子上，触发器不收到 pointerleave，提示保持

指针从 A 向上移到被 A 的提示框盖住的相邻格子 B
  → A 立即关闭（退场动画期间提示框仍在 DOM 里）
  → 提示框不命中，B 直接收到 pointermove 并打开
```

## 验收

- 热力图日 / 周 / 累计三种视图：悬停格子 A 后，水平、垂直、斜向移到相邻格子 B，B 的第一次移动后提示即显示 B 的日期与数值，A 的提示关闭。快速扫过多个格子，停下后只剩最后一个格子的提示。
- 指针离开热力图后提示立即关闭，重新进入能正常打开。
- 指针停在格子内任意纵向位置（上沿内 2px 到下沿内 2px）直接悬停，提示都稳定显示，不闪断；向上移到被提示框盖住的相邻格子，不需要额外移动，提示即显示相邻格子的内容。
- 热力图提示框不命中指针：落在提示框范围内的点，命中的是下面的格子或页面元素。
- 未开启 `disableHoverableContent` 的提示行为不变：离开触发器后指针经宽限区进入提示框，提示保持，提示框仍命中指针。
- AI 生成中悬停 Composer 工具栏的任一提示（添加上下文、切换模式、增强提示词、提示词增强设置、生成指标胶囊、模型选择、思考级别、停止生成），提示持续显示到指针离开、失焦或按 Esc。空闲时行为相同。
- 生成中键盘聚焦这些入口，提示同样持续显示，Esc 或失焦关闭。
- 作用域外的提示（消息区、侧栏）在所在容器真实滚动时仍然关闭。
- 作用域内触发器的其他祖先滚动容器（不是声明的那个）滚动时，提示仍然关闭。
- 生成期间自动贴底、「回到底部」按钮、时间线合成 `scroll` 的次数与改动前一致。
