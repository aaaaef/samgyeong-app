import Link from 'next/link';
import { ABOUT_HREF } from '@/contract/links';

/** 모든 화면 아래에 두는 출처 링크 (명세 S8) */
export function AboutLink() {
  return (
    <footer className="about-link">
      <Link href={ABOUT_HREF}>자료 출처와 계산 방법</Link>
    </footer>
  );
}
