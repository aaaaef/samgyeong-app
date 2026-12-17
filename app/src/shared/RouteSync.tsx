'use client';

import { usePathname, useSearchParams } from 'next/navigation';
import { useEffect } from 'react';
import { refreshMode } from '@/contract/clock';

/** 화면을 옮기면 주소의 ?demo=를 다시 읽고, 휴대폰 틀 안의 스크롤을 맨 위로 올린다 */
export function RouteSync() {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  useEffect(() => refreshMode(), [pathname, search]);
  useEffect(() => {
    document.getElementById('phone-scroll')?.scrollTo(0, 0);
  }, [pathname]);
  return null;
}
