import type { ThemeConfig } from "antd";

// 与 styles/tokens.css 保持同一套取值：Ant Design 组件读取这里的令牌，自研组件读取 CSS 变量。
export const antdTheme: ThemeConfig = {
  token: {
    colorPrimary: "#4f46e5",
    // 悬停态比常态更深：antd 默认把悬停色调浅，白字或文字落在浅色悬停态上的对比度只有 2~4:1，达不到 4.5:1。
    colorPrimaryHover: "#4338ca",
    colorLinkHover: "#4338ca",
    colorInfo: "#4f46e5",
    colorSuccess: "#15803d",
    // 成功态的浅底与边框：antd 按主色推导的结果偏灰暗，与 tokens.css 的 --color-success-soft / --color-success-border 取同一组值。
    colorSuccessBg: "#f0fdf4",
    colorSuccessBorder: "#bbf7d0",
    colorWarning: "#b45309",
    // 危险色同时用作文字色：落在选中行、悬停行与浅红底（#f3f0ff、#f6f6f7、#fef2f2）上时对比度仍不低于 4.5:1。
    colorError: "#b91c1c",
    colorErrorHover: "#991b1b",
    colorTextBase: "#18181b",
    colorBgBase: "#ffffff",
    colorBgLayout: "#fafafa",
    colorBorder: "#e6e6e9",
    colorBorderSecondary: "#efeff1",
    colorTextSecondary: "#52525b",
    colorTextTertiary: "#63636b",
    colorTextQuaternary: "#8b8b95",
    // 占位文字也要读得清：落在禁用控件的灰底（#ececef）上时对比度仍不低于 4.5:1。
    colorTextPlaceholder: "#63636b",
    colorFillAlter: "#f6f6f7",
    colorFillQuaternary: "#f4f4f5",
    colorFillTertiary: "#ececef",
    fontFamily:
      '"Inter Variable", Inter, "PingFang SC", "Microsoft YaHei", "Noto Sans SC", system-ui, sans-serif',
    fontSize: 13,
    fontSizeSM: 12,
    fontSizeLG: 14,
    borderRadius: 6,
    borderRadiusSM: 4,
    borderRadiusLG: 8,
    borderRadiusXS: 3,
    controlHeight: 32,
    controlHeightSM: 26,
    controlHeightLG: 38,
    lineHeight: 1.5385,
    boxShadow: "0 8px 24px rgba(24, 24, 27, 0.1), 0 0 0 1px rgba(24, 24, 27, 0.05)",
    boxShadowSecondary: "0 8px 24px rgba(24, 24, 27, 0.1), 0 0 0 1px rgba(24, 24, 27, 0.05)",
    motionDurationMid: "0.14s",
    motionDurationSlow: "0.2s",
  },
  components: {
    Table: {
      headerBg: "#fafafa",
      headerColor: "#63636b",
      headerSplitColor: "transparent",
      headerSortActiveBg: "#f1f1f3",
      headerSortHoverBg: "#f1f1f3",
      bodySortBg: "transparent",
      rowHoverBg: "#f6f6f7",
      borderColor: "#efeff1",
      cellPaddingBlockSM: 8,
      cellPaddingInlineSM: 12,
    },
    Tag: { defaultBg: "#f6f6f7", defaultColor: "#52525b" },
    // 开关关闭态的轨道色：承载白色的「关闭」文字，对比度需不低于 4.5:1。
    Switch: { colorTextQuaternary: "#71717a", colorTextTertiary: "#63636b" },
  },
};

// 系统要求减少动态效果时使用：motion 令牌为 false 时，antd 把组件动画时长归零，
// 同时让弹层、抽屉等不再等待动画事件，打开与关闭立即生效。
export const antdReducedMotionTheme: ThemeConfig = {
  ...antdTheme,
  token: { ...antdTheme.token, motion: false },
};
