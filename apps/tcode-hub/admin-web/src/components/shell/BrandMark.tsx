/** 品牌标识，图形与站点图标一致；装饰性元素，由相邻文字提供名称。 */
export function BrandMark({ size = 24 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 256 256"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <rect width="256" height="256" rx="56" fill="#18181b" />
      <g stroke="#ffffff" strokeWidth="30" strokeLinecap="round" strokeLinejoin="round">
        <path d="M72 78H184" />
        <path d="M128 78V184" />
      </g>
    </svg>
  );
}
