/** 인정(人定)을 알리던 종. 직접 그린 범종 */
export function Bell({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 64 80" aria-hidden="true">
      <path d="M24 14 C 20 1 44 1 40 14" fill="none" stroke="currentColor" strokeWidth="4" />
      <path
        d="M32 11 C 47 11 52 18 54 34 C 56 50 56 60 55 76 C 44 79 20 79 9 76 C 8 60 8 50 10 34 C 12 18 17 11 32 11 Z"
        fill="currentColor"
      />
      <g fill="none" stroke="var(--paper)" strokeWidth="1.5">
        <path d="M13 23 C 24 26 40 26 51 23 M11 30 C 24 33 40 33 53 30 M9 69 C 24 72 40 72 55 69" />
        <path d="M11.5 27 C 24 30 40 30 52.5 27" strokeDasharray="1.5 3" strokeWidth="3" />
        <path d="M9 64 C 24 67 40 67 55 64" />
      </g>
    </svg>
  );
}
