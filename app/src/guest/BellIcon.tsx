/** 인정(人定)을 알리던 종. 무늬의 색은 놓인 바탕색을 따른다 */
export function BellIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 64 80" aria-hidden="true">
      <path d="M24 14 C 20 1 44 1 40 14" fill="none" stroke="currentColor" strokeWidth="4" />
      <path
        d="M32 11 C 47 11 52 18 54 34 C 56 50 56 60 55 76 C 44 79 20 79 9 76 C 8 60 8 50 10 34 C 12 18 17 11 32 11 Z"
        fill="currentColor"
      />
      <path
        d="M12 26 C 24 29 40 29 52 26 M9 66 C 24 69 40 69 55 66"
        fill="none"
        stroke="var(--bell-line, var(--paper))"
        strokeWidth="2"
      />
    </svg>
  );
}
