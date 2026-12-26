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
      <path
        d="M28 52V28h10.5c7.2 0 11.5 3.6 11.5 9.4 0 5.9-4.3 9.5-11.5 9.5H36V52h-8zm8-12.2h2.2c2.8 0 4.4-1.3 4.4-3.4s-1.6-3.3-4.4-3.3H36v6.7z"
        fill="#ffffff"
      />
      <circle cx="54" cy="50" r="5" fill="#49c0f5" />
    </svg>
  );
}
