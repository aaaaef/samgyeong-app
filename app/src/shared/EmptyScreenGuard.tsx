'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useRef } from 'react';

/** 화면 코드를 받는 동안에는 잠깐 빌 수 있다. 그보다 오래 비어 있으면 내용을 받지 못한 것이다 */
const WAIT_MS = 500;

const isEmpty = () => document.querySelector('main')?.childElementCount === 0;

/**
 * 링크를 누를 때 시작한 미리 받기가 끊기면 Next(16.5)는 다시 받지 않고 주소만 바꾼 채 빈 화면을
 * 남긴다. 그때 문서를 새로 연다. 통신이 없으면 서비스 워커가 저장해 둔 화면이 열린다.
 * 화면 안에서 옮겨 왔을 때만 보므로, 새로 연 문서가 비어 있어도 되풀이하지 않는다.
 */
export function EmptyScreenGuard() {
  const pathname = usePathname();
  const shown = useRef(pathname);
  useEffect(() => {
    if (shown.current === pathname) return;
    shown.current = pathname;
    if (!isEmpty()) return;
    const timer = setTimeout(() => {
      if (isEmpty()) window.location.reload();
    }, WAIT_MS);
    return () => clearTimeout(timer);
  }, [pathname]);
  return null;
}
