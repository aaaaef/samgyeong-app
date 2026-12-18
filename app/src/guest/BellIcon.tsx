/** 인정(人定)을 알리던 종. 직접 그린 범종이고, 무늬의 색은 놓인 바탕색을 따른다 */
export function BellIcon({ className }: { className?: string }) {
  const line = 'var(--bell-line, var(--paper))';
  return (
    <svg className={className} viewBox="0 0 120 160" aria-hidden="true">
      {/* 음통과 용뉴 */}
      <rect x="56.5" y="3" width="7" height="18" rx="1.5" fill="currentColor" />
      <path
        d="M45 22 C 39 4 54 3 60 12 C 66 3 81 4 75 22"
        fill="none"
        stroke="currentColor"
        strokeWidth="5"
        strokeLinecap="round"
      />
      {/* 아래로 살짝 오므라드는 몸 */}
      <path
        d="M60 19 C 83 19 92 29 96 52 C 101 82 104 110 100 147 C 85 152 35 152 20 147 C 16 110 19 82 24 52 C 28 29 37 19 60 19 Z"
        fill="currentColor"
      />
      {/* 어깨띠, 아래띠, 유곽, 당좌 */}
      <g fill="none" stroke={line} strokeWidth="1.6">
        <path d="M27 41 C 45 46 75 46 93 41 M25.5 49 C 45 54 75 54 94.5 49 M19 130 C 40 135 80 135 101 130 M19.5 139 C 40 144 80 144 100.5 139" />
        <rect x="31" y="59" width="21" height="21" rx="1" />
        <rect x="68" y="59" width="21" height="21" rx="1" />
        <circle cx="60" cy="107" r="10" />
        <circle cx="60" cy="107" r="4.5" />
      </g>
      <g fill={line}>
        <circle cx="36" cy="64" r="1.2" />
        <circle cx="73" cy="64" r="1.2" />
        <circle cx="41.5" cy="64" r="1.2" />
        <circle cx="78.5" cy="64" r="1.2" />
        <circle cx="47" cy="64" r="1.2" />
        <circle cx="84" cy="64" r="1.2" />
        <circle cx="36" cy="69.5" r="1.2" />
        <circle cx="73" cy="69.5" r="1.2" />
        <circle cx="41.5" cy="69.5" r="1.2" />
        <circle cx="78.5" cy="69.5" r="1.2" />
        <circle cx="47" cy="69.5" r="1.2" />
        <circle cx="84" cy="69.5" r="1.2" />
        <circle cx="36" cy="75" r="1.2" />
        <circle cx="73" cy="75" r="1.2" />
        <circle cx="41.5" cy="75" r="1.2" />
        <circle cx="78.5" cy="75" r="1.2" />
        <circle cx="47" cy="75" r="1.2" />
        <circle cx="84" cy="75" r="1.2" />
      </g>
    </svg>
  );
}
