'use client';

import { useEffect } from 'react';

/** 개발 서버에서는 등록하지 않는다. 고친 화면 대신 저장된 화면이 보이는 일을 막는다 */
export function RegisterServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return;
    // 등록에 실패해도 통신이 되는 동안은 모든 기능이 같다
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }, []);
  return null;
}
