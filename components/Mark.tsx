export function Mark({ size = 36 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 80 80"
      aria-hidden="true"
      className="mark"
    >
      <rect x="8" y="8" width="64" height="64" rx="16" fill="#163f86" />
      <circle cx="28" cy="50" r="6" fill="#ffffff" />
      <path
        d="M32 46 L46 32"
        fill="none"
        stroke="#ffffff"
        strokeWidth="5"
        strokeLinecap="round"
      />
      <circle cx="50" cy="28" r="6" fill="#49c0f5" />
    </svg>
  );
}
