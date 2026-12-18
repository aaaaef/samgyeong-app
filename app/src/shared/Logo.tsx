import styles from './logo.module.css';

/** '삼경'을 가는 한 줄 획으로 직접 그린 자개 로고. 글자는 옆에 따로 두고 이 그림은 읽어 주기에서 뺀다 */
export function Logo({ draw = false }: { draw?: boolean }) {
  const gradient = draw ? 'intro-pearl' : 'logo-pearl';
  return (
    <svg className={draw ? `${styles.logo} ${styles.logoDraw}` : styles.logo} viewBox="0 0 240 120" aria-hidden="true">
      <defs>
        <linearGradient id={gradient} gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="240" y2="90">
          <stop offset="0" stopColor="#f9cfe2" />
          <stop offset=".2" stopColor="#bff0e2" />
          <stop offset=".4" stopColor="#d9cdfb" />
          <stop offset=".6" stopColor="#fde6c4" />
          <stop offset=".8" stopColor="#b5e2f8" />
          <stop offset="1" stopColor="#f6c4de" />
        </linearGradient>
      </defs>
      <g fill="none" stroke={`url(#${gradient})`} strokeLinecap="round" strokeLinejoin="round" strokeWidth="3.2">
        <path pathLength="1" d="M44 10 C43 34 32 52 10 62 M44 26 C49 42 60 54 76 61" />
        <path pathLength="1" d="M96 6 V68 M96 34 H114" />
        <rect pathLength="1" x="30" y="80" width="68" height="30" rx="3" />
        <path pathLength="1" d="M134 16 H178 C178 36 166 52 140 62" />
        <path pathLength="1" d="M212 6 V70 M190 26 H212 M190 44 H212" />
        <ellipse pathLength="1" cx="184" cy="95" rx="25" ry="15.5" />
      </g>
    </svg>
  );
}

export function Brand() {
  return (
    <span className={styles.brand}>
      <Logo />
      <span className={styles.brandName}>삼경</span> <span lang="zh-Hant">三更</span>
    </span>
  );
}
