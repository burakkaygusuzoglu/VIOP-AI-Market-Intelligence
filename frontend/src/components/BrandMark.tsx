/** The VIOP Intelligence mark: a rising research line ending in a signal point. */
export function BrandMark({ size = 32 }: { readonly size?: number }) {
  return (
    <svg
      className="brand-mark"
      width={size}
      height={size}
      viewBox="0 0 64 64"
      aria-hidden="true"
      focusable="false"
    >
      <rect width="64" height="64" rx="14" fill="var(--color-surface-raised)" />
      <rect
        x="1.5"
        y="1.5"
        width="61"
        height="61"
        rx="12.5"
        fill="none"
        stroke="var(--color-accent)"
        strokeWidth="3"
      />
      <path
        d="M14 44 L26 30 L35 37 L50 20"
        fill="none"
        stroke="var(--color-accent)"
        strokeWidth="5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="50" cy="20" r="4.5" fill="var(--color-waiting)" />
    </svg>
  );
}
